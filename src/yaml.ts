import { loadAll, YAMLException } from "js-yaml";
import {
	basics,
	describeInside,
	explainMistake,
	glance,
	type Mistake,
	measure,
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

export function explainYaml(text: string): Explanation {
	let documents: unknown[];
	try {
		documents = loadAll(text);
	} catch (error) {
		if (!(error instanceof YAMLException)) throw error;
		return explainMistake("yaml", "yaml", text, readMistake(error, text));
	}

	const isSingle = documents.length <= 1;
	const value = isSingle ? documents[0] : documents;
	const sizes = documents.map(measure);
	const properties = sizes.reduce((sum, size) => sum + size.properties, 0);
	const depth = Math.max(0, ...sizes.map((size) => size.depth));
	return {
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
		// Shown as written: rewriting could lose comments or change values.
		outputs: [{ title: "Content", text, language: "yaml" }],
	};
}
