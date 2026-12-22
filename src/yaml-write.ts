import { type Changes, type Data, DateText, NumberText } from "./data";

/** Text that is safe without quotes: starts with a letter, _ or /, and has no special marks. */
const PLAIN = /^[\p{L}_/](?:[\p{L}\p{N} _./@+%()$=-]|:(?=[^\s:]))*$/u;
/** Words that YAML, in one version or another, reads as something other than text. */
const RESERVED = /^(?:true|false|null|yes|no|on|off|y|n)$/i;
/** Allowed in JSON text, but not in YAML. */
const UNPRINTABLE = /[\u007f-\u009f\u2028\u2029\ufeff\ufffe\uffff]/g;

function writeText(text: string): string {
	if (PLAIN.test(text) && !RESERVED.test(text) && !text.endsWith(" "))
		return text;
	return JSON.stringify(text).replace(
		UNPRINTABLE,
		(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

/** Several lines read best as a block, when nothing in them would be lost. */
function writeBlock(text: string, pad: string): string | undefined {
	if (!/^[^\s\p{C}][^\p{C}\u2028\u2029]*\n/u.test(text)) return undefined;
	if (/[^\P{C}\n]|[\u2028\u2029]|\n[ \t]+(?:\n|$)|\n\n$/u.test(text))
		return undefined;
	const endsWithBreak = text.endsWith("\n");
	const lines = (endsWithBreak ? text.slice(0, -1) : text).split("\n");
	return [
		endsWithBreak ? "|" : "|-",
		...lines.map((line) => (line === "" ? "" : pad + line)),
	].join("\n");
}

function writeScalar(value: Data, pad: string): string {
	if (value instanceof Map) return "{}";
	if (Array.isArray(value)) return "[]";
	if (value instanceof DateText) return value.text;
	if (value instanceof NumberText)
		return value.isSpecial
			? value.text.replace("Infinity", ".inf").replace("NaN", ".nan")
			: value.text;
	if (typeof value !== "string") return String(value);
	return writeBlock(value, pad) ?? writeText(value);
}

const hasContent = (value: Data): value is Data[] | Map<string, Data> =>
	(value instanceof Map && value.size > 0) ||
	(Array.isArray(value) && value.length > 0);

export function writeYaml(data: Data, _changes: Changes): string {
	if (!hasContent(data)) return `${writeScalar(data, "  ")}\n`;
	const lines: string[] = [];
	/** `start` begins the first line, which may already hold a dash. */
	const write = (
		value: Data[] | Map<string, Data>,
		pad: string,
		start: string,
	) => {
		const inner = `${pad}  `;
		let lead = start;
		if (Array.isArray(value)) {
			for (const child of value) {
				if (hasContent(child)) write(child, inner, `${lead}- `);
				else lines.push(`${lead}- ${writeScalar(child, inner)}`);
				lead = pad;
			}
			return;
		}
		for (const [name, child] of value) {
			if (hasContent(child)) {
				lines.push(`${lead}${writeText(name)}:`);
				write(child, inner, inner);
			} else
				lines.push(
					`${lead}${writeText(name)}: ${writeScalar(child, inner)}`,
				);
			lead = pad;
		}
	};
	write(data, "", "");
	return `${lines.join("\n")}\n`;
}
