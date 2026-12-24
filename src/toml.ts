import { parse, TomlDate, TomlError } from "smol-toml";
import { type Changes, type Data, DateText, NumberText } from "./data";
import {
	basics,
	describeConversion,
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
			/redefine|already defined/,
			"Repeated name",
			"This name already has a value above, so one of them would be lost.",
			"This is already defined above",
		],
		[
			/unfinished string|newlines? .*not allowed/,
			"Missing closing quote",
			"Text must start and end with the same quote on one line. Use three quotes for several lines.",
			"A quote is never closed",
		],
		[
			/leading zero/,
			"Number starting with zero",
			"Put it in quotes if it is a code or an ID, or remove the zero.",
			"Remove the zero or add quotes",
		],
		[
			/end of structure|unfinished|end-of-file/,
			"Missing comma or closing bracket",
			"Items must be separated by commas, and a [ or { must be closed.",
			"Expected a comma or closing bracket before this",
		],
		[
			/invalid value/,
			"Value that TOML doesn't understand",
			"Text needs quotes around it. Without them, only numbers, dates, true and false are allowed.",
			"Text here needs quotes",
		],
		[
			/key/,
			"Name that TOML doesn't understand",
			"Names can use letters, digits, - and _. Anything else needs quotes around it.",
			"This name isn't allowed without quotes",
		],
	];

function readMistake(error: TomlError, text: string): Mistake {
	const reason = (error.message.split("\n")[0] ?? "").replace(
		/^Invalid TOML document: /,
		"",
	);
	const [, title, help, hint] = MISTAKES.find(([pattern]) =>
		pattern.test(reason),
	) ?? [
		undefined,
		"Mistake",
		`The TOML reader says: ${reason}.`,
		"This can't be read",
	];
	let lineStart = 0;
	for (let line = 1; line < error.line; line++)
		lineStart = text.indexOf("\n", lineStart) + 1;
	const offset = Math.min(lineStart + error.column - 1, text.length);
	return { offset, title, help, hint };
}

const TEXT_OR_COMMENT =
	/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'[^'\n]*'|#.*/g;

/** Tables can't be told apart from other objects once the data has been read. */
function countTables(text: string): number {
	const withoutText = text.replace(TEXT_OR_COMMENT, "x");
	return (
		withoutText.match(/^[ \t]*\[{1,2}[^[\],\n]+\]{1,2}[ \tx]*\r?$/gm)
			?.length ?? 0
	);
}

export function explainToml(text: string): Explanation {
	let value: unknown;
	try {
		// Without this, whole numbers that JavaScript can't hold are an error.
		value = parse(text, { integersAsBigInt: true });
	} catch (error) {
		if (!(error instanceof TomlError)) throw error;
		return explainMistake("toml", "toml", text, readMistake(error, text));
	}
	const { properties, depth } = measure(value);
	return {
		type: "toml",
		summary: summarise(value, properties),
		sections: [
			...describeInside(value),
			glance([
				...basics(text),
				{ label: "Tables", value: formatNumber(countTables(text)) },
				...shapeFacts(properties, depth),
			]),
		],
		conversion: describeConversion("toml", value),
		// Shown as written: rewriting could lose comments or change values.
		outputs: [{ title: "Content", text, language: "toml" }],
	};
}

const LONG_DECIMAL =
	/(?<![\w.:-])\d[\d_]*\.[\d_]{8,}(?:e[+-]?\d+)?|(?<![\w.:-])\d[\d_]{8,}\.[\d_]+(?:e[+-]?\d+)?/gi;

/** Only the digits that matter, so that 1.50 equals 1.5. */
const digitsOf = (number: string) =>
	number
		.replace(/e.*$/i, "")
		.replace(/^(\d+)$/, "$1.")
		.replace(".", "")
		.replace(/^0+|0+$/g, "");

export function readTomlData(source: string, changes: Changes): Data {
	for (const [match] of source.matchAll(TEXT_OR_COMMENT)) {
		if (!match.startsWith("#")) continue;
		changes.add("Comments are left out");
		break;
	}
	// The reader rounds these, so compare with what was written.
	const withoutText = source.replace(TEXT_OR_COMMENT, "x");
	if (/:\d\d\.\d{3}\d*[1-9]/.test(withoutText))
		changes.add("Times are cut to milliseconds");
	for (const [number] of withoutText.matchAll(LONG_DECIMAL)) {
		const plain = number.replaceAll("_", "");
		if (digitsOf(plain) === digitsOf(String(Number(plain)))) continue;
		changes.add("Decimals with very many digits are rounded");
		break;
	}
	return toData(parse(source, { integersAsBigInt: true }));
}

function toData(value: unknown): Data {
	if (typeof value === "bigint") return new NumberText(String(value));
	if (typeof value === "number") {
		// Keeps 1.0 from turning into a whole number.
		const text = Object.is(value, -0) ? "-0" : String(value);
		return new NumberText(/^-?\d+$/.test(text) ? `${text}.0` : text);
	}
	// The reader adds milliseconds that weren't there.
	if (value instanceof TomlDate)
		return new DateText(value.toISOString().replace(/\.000(?!\d)/, ""));
	if (Array.isArray(value)) return value.map(toData);
	if (typeof value === "object" && value !== null)
		return new Map(
			Object.entries(value).map(([name, child]) => [name, toData(child)]),
		);
	return value as string | boolean;
}
