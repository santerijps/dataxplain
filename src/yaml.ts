import {
	boolCoreTag,
	defineMappingTag,
	defineScalarTag,
	floatCoreTag,
	intCoreTag,
	loadAll,
	NOT_RESOLVED,
	nullCoreTag,
	Schema,
	seqTag,
	strTag,
	YAMLException,
} from "js-yaml";
import {
	type Changes,
	ConversionError,
	type Data,
	type DataMap,
	NumberText,
} from "./data";
import {
	basics,
	describeConversion,
	describeInside,
	explainMistake,
	glance,
	type Mistake,
	measure,
	type Read,
	shapeFacts,
	summarise,
} from "./describe";
import { formatNumber } from "./format";
import type { Explanation } from "./types";

/** Plain words for the mistakes people make most. Matched against the parser's own. */
const MISTAKES: [pattern: RegExp, title: string, help: string, hint: string][] =
	[
		[
			/tab characters/,
			"Tab used for indentation",
			"YAML only allows spaces at the start of a line.",
			"Replace the tab with spaces",
		],
		[
			/duplicated mapping key/,
			"Repeated name",
			"The same name appears twice at this level, so one value would be lost.",
			"This name is already used above",
		],
		[
			/single quoted|double quoted/,
			"Missing closing quote",
			"Text that starts with a quote must end with the same one.",
			"A quote is never closed",
		],
		[
			/flow collection/,
			"Missing closing bracket",
			"A [ or { must be closed. The data may have been cut off when it was copied.",
			"A bracket is never closed",
		],
		[
			/unidentified alias/,
			"Unknown reference",
			"A * refers back to something marked with &, but there is no such mark.",
			"Nothing with this name was marked with &",
		],
		[
			/bad indentation|document separator is expected/,
			"Unexpected text or indentation",
			"Check that lines at the same level start in the same column, and put quotes around text that contains a colon followed by a space.",
			"This doesn't fit with the lines around it",
		],
	];

function readMistake(error: YAMLException, text: string): Mistake {
	const reason = error.reason || "unreadable YAML";
	const [, title, help, hint] = MISTAKES.find(([pattern]) =>
		pattern.test(reason),
	) ?? [
		undefined,
		"Mistake",
		`The YAML reader says: ${reason}.`,
		"This can't be read",
	];
	const offset = Math.min(error.mark?.position ?? 0, text.length);
	return { offset, title, help, hint };
}

export function explainYaml(text: string): Read {
	let documents: unknown[];
	try {
		documents = loadAll(text);
	} catch (error) {
		if (!(error instanceof YAMLException)) throw error;
		return {
			explanation: explainMistake(
				"yaml",
				"yaml",
				text,
				readMistake(error, text),
			),
		};
	}

	const isSingle = documents.length <= 1;
	const value = isSingle ? documents[0] : documents;
	const sizes = documents.map(measure);
	const properties = sizes.reduce((sum, size) => sum + size.properties, 0);
	const depth = Math.max(0, ...sizes.map((size) => size.depth));
	const explanation: Explanation = {
		type: "yaml",
		summary: isSingle
			? summarise(value, properties)
			: `${formatNumber(documents.length)} documents in one, separated by ---.`,
		sections: [
			glance([
				...basics(text),
				{ label: "Documents", value: formatNumber(documents.length) },
				...shapeFacts(properties, depth),
			]),
			...describeInside(
				value,
				isSingle ? undefined : "Each document has",
			),
		],
		conversion: describeConversion("yaml", value),
		// Shown as written: rewriting could lose comments or change values.
		outputs: [{ title: "Content", text, language: "yaml" }],
	};
	return { explanation, value };
}

// Reading for conversion, which keeps numbers and the order of names as written

/** Rewrites a YAML number in JSON's notation, without changing its value. */
function readNumber(source: string): NumberText {
	const sign = source.startsWith("-") ? "-" : "";
	const digits = source.replace(/^[+-]/, "");
	if (/^\.inf$/i.test(digits)) return new NumberText(`${sign}Infinity`);
	if (/^\.nan$/i.test(digits)) return new NumberText("NaN");
	if (/^0[box]/.test(digits)) return new NumberText(sign + BigInt(digits));
	const [, whole = "", decimals = "", exponent = ""] =
		/^(\d*)(?:\.(\d*))?(.*)$/.exec(digits) ?? [];
	return new NumberText(
		sign +
			(whole.replace(/^0+(?=\d)/, "") || "0") +
			(decimals && `.${decimals}`) +
			exponent,
	);
}

const asText = (tag: typeof intCoreTag | typeof floatCoreTag) =>
	defineScalarTag<NumberText>(tag.tagName, {
		implicit: true,
		implicitFirstChars: tag.implicitFirstChars,
		resolve: (source, isExplicit, name) =>
			tag.resolve(source, isExplicit, name) === NOT_RESOLVED
				? NOT_RESOLVED
				: readNumber(source),
		identify: () => false,
	});

function readName(key: unknown): string {
	if (key instanceof NumberText) return key.text;
	if (typeof key === "object" && key !== null)
		throw new ConversionError(
			"This uses a list or an object as a name, which only YAML allows.",
		);
	return String(key);
}

/** Names that came from a << reference, which the names around it may replace. */
const merged = new WeakMap<DataMap, Set<string>>();

const mapTag = defineMappingTag<DataMap>("tag:yaml.org,2002:map", {
	create: () => new Map(),
	addPair: (map, key, value) => {
		const name = readName(key);
		const sources = Array.isArray(value) ? value : [value];
		if (name === "<<" && sources.every((source) => source instanceof Map)) {
			const names = merged.get(map) ?? new Set();
			merged.set(map, names);
			for (const source of sources as DataMap[])
				for (const [inner, child] of source)
					if (!map.has(inner)) {
						map.set(inner, child);
						names.add(inner);
					}
			return "";
		}
		map.set(name, value as Data);
		merged.get(map)?.delete(name);
		return "";
	},
	has: (map, key) => {
		const name = readName(key);
		return map.has(name) && !merged.get(map)?.has(name);
	},
	keys: (map) => map.keys(),
	get: (map, key) => map.get(readName(key)),
	identify: () => false,
});

const exactSchema = new Schema([
	strTag,
	nullCoreTag,
	boolCoreTag,
	asText(intCoreTag),
	asText(floatCoreTag),
	seqTag,
	mapTag,
]);

export function readYamlData(source: string, changes: Changes): Data {
	const documents = loadAll(source, { schema: exactSchema }) as Data[];
	if (documents.length > 1)
		changes.add("The separate documents become one list");
	if (hasComments(source)) changes.add("Comments are left out");
	const data = documents.length > 1 ? documents : (documents[0] ?? null);
	checkReferences(data, changes);
	return data;
}

const MAX_VALUES = 10_000_000;

/** References can repeat data endlessly, so measure it before writing it out. */
function checkReferences(data: Data, changes: Changes) {
	const sizes = new Map<Data, number>();
	const measureValue = (value: Data): number => {
		if (!(value instanceof Map) && !Array.isArray(value)) return 1;
		const known = sizes.get(value);
		if (known !== undefined) {
			if (Number.isNaN(known))
				throw new ConversionError(
					"This refers back to itself, which only YAML allows.",
				);
			changes.add("References (& and *) are written out in full");
			return known;
		}
		sizes.set(value, Number.NaN);
		let size = 1;
		for (const child of value.values()) size += measureValue(child);
		sizes.set(value, size);
		return size;
	};
	if (measureValue(data) > MAX_VALUES)
		throw new ConversionError(
			"With its references written out in full, this would be too large.",
		);
}

function hasComments(source: string): boolean {
	/** Indentation of the name that owns a block of text, where # is just text. */
	let block = -1;
	for (const line of source.split("\n")) {
		const indent = line.search(/\S/);
		if (indent < 0 || (block >= 0 && indent > block)) continue;
		block = -1;
		const bare = line.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, "x");
		if (/(?:^|\s)#/.test(bare)) return true;
		if (/(?:^|[\s:-])[|>][+\-\d]*\s*$/.test(bare)) block = indent;
	}
	return false;
}
