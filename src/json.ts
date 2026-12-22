/**
 * Checks and formats JSON from its original text. `JSON.parse` followed by
 * `JSON.stringify` would silently round large numbers and drop repeated names.
 */

export interface JsonError {
	offset: number;
	/** What is wrong, without a full stop. */
	title: string;
	/** Why, and how to fix it. */
	help: string;
	/** Shown beside the line itself. */
	hint: string;
}

export interface JsonFormatted {
	ok: true;
	formatted: string;
	properties: number;
	depth: number;
}

export type JsonResult = JsonFormatted | { ok: false; error: JsonError };

type Expecting =
	| "value"
	| "value or end"
	| "name"
	| "name or end"
	| "colon"
	| "comma or end"
	| "nothing";

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WORD = /[\p{L}\p{N}_$.+-]+/uy;
const LITERALS = ["true", "false", "null"];
/** Stops absurdly nested data from producing gigabytes of indentation. */
const MAX_INDENT = 100;
const INDENTS = Array.from(
	{ length: MAX_INDENT + 1 },
	(_, depth) => `\n${"  ".repeat(depth)}`,
);

const matchAt = (pattern: RegExp, source: string, at: number) => {
	pattern.lastIndex = at;
	return pattern.exec(source)?.[0] ?? "";
};

/** Returns the end of the string that starts at `start`, or what is wrong with it. */
function readString(source: string, start: number): number | JsonError {
	for (let i = start + 1; i < source.length; i++) {
		const code = source.charCodeAt(i);
		if (code === 0x22) return i + 1;
		if (code === 0x5c) {
			const escaped = source.charAt(i + 1);
			const valid =
				escaped === "u"
					? /^[0-9a-fA-F]{4}$/.test(source.slice(i + 2, i + 6))
					: escaped !== "" && '"\\/bfnrt'.includes(escaped);
			if (!valid)
				return {
					offset: i,
					title: "Backslash that JSON doesn't understand",
					help: "To write a backslash itself, double it.",
					hint: "Double this backslash",
				};
			i += escaped === "u" ? 5 : 1;
		} else if (code === 0x0a || code === 0x0d) {
			break;
		} else if (code < 0x20) {
			return {
				offset: i,
				title: "Invisible character inside text",
				help: "Tabs and other control characters must be escaped, such as \\t for a tab.",
				hint: "Escape the invisible character",
			};
		}
	}
	return {
		offset: start,
		title: "Missing closing quote",
		help: "Text must start and end with a double quote on the same line.",
		hint: "The text that starts here is never closed",
	};
}

export function formatJson(source: string): JsonResult {
	const out: string[] = [];
	const open: number[] = [];
	let expecting: Expecting = "value";
	let properties = 0;
	let depth = 0;
	let lastComma = 0;
	let lastEnd = 0;
	let i = 0;

	const fail = (
		offset: number,
		title: string,
		help: string,
		hint: string,
	): JsonResult => ({ ok: false, error: { offset, title, help, hint } });
	const newline = () => INDENTS[Math.min(open.length, MAX_INDENT)] ?? "\n";
	const afterValue = (): Expecting =>
		open.length > 0 ? "comma or end" : "nothing";

	while (true) {
		while (i < source.length && " \t\n\r".includes(source.charAt(i))) i++;
		if (i >= source.length) break;
		const char = source.charAt(i);

		if (expecting === "nothing")
			return fail(
				i,
				"More text after the end",
				"The JSON is complete before this point. Several values in a row, one per line, is a different format called JSON Lines.",
				"The JSON already ended before this",
			);
		if (char === "/" && "/*".includes(source.charAt(i + 1) || " "))
			return fail(
				i,
				"Comment",
				"JSON doesn't allow comments. Remove it.",
				"Remove this comment",
			);

		const inObject = source.charAt(open.at(-1) ?? -1) === "{";
		const isEnd = char === "}" || char === "]";

		if (expecting === "colon") {
			if (char !== ":")
				return fail(
					lastEnd - 1,
					"Missing colon",
					"A property name must be followed by a colon and a value.",
					"Add a colon after this name",
				);
			out.push(": ");
			expecting = "value";
			i++;
			continue;
		}

		if (isEnd && expecting.endsWith("or end")) {
			if ((char === "}") !== inObject)
				return fail(
					i,
					"Mismatched bracket",
					`This closes with ${char}, but the matching opening bracket is ${inObject ? "{" : "["}.`,
					`Expected ${inObject ? "}" : "]"} here`,
				);
			open.pop();
			if (expecting === "comma or end") out.push(newline());
			out.push(char);
			lastEnd = ++i;
			expecting = afterValue();
			continue;
		}

		if (expecting === "comma or end") {
			if (char !== ",")
				return fail(
					lastEnd - 1,
					"Missing comma",
					`${inObject ? "Properties" : "Items"} must be separated by commas.`,
					"Add a comma at the end of this",
				);
			out.push(",");
			lastComma = i++;
			expecting = inObject ? "name" : "value";
			continue;
		}

		// From here on, a name or a value is needed.
		const needsName = expecting === "name" || expecting === "name or end";
		if (isEnd && out.at(-1) === ",")
			return fail(
				lastComma,
				"Extra comma",
				`JSON doesn't allow a comma after the last ${inObject ? "property" : "item"}.`,
				"Remove this comma",
			);
		if (char === "'")
			return fail(
				i,
				"Single quotes",
				"JSON only allows double quotes.",
				"Use double quotes here",
			);
		if (needsName && char !== '"')
			return fail(
				i,
				matchAt(WORD, source, i) !== ""
					? "Name without quotes"
					: "Missing property name",
				"Property names must be in double quotes.",
				"Expected a name in double quotes here",
			);

		if (open.length > 0 && (needsName || !inObject)) out.push(newline());

		if (char === '"') {
			const end = readString(source, i);
			if (typeof end !== "number") return { ok: false, error: end };
			out.push(source.slice(i, end));
			lastEnd = i = end;
			if (needsName) properties++;
			expecting = needsName ? "colon" : afterValue();
		} else if (char === "{" || char === "[") {
			open.push(i++);
			depth = Math.max(depth, open.length);
			out.push(char);
			expecting = char === "{" ? "name or end" : "value or end";
		} else {
			const word = matchAt(WORD, source, i);
			if (!LITERALS.includes(word) && matchAt(NUMBER, source, i) !== word)
				return fail(
					i,
					"Value that JSON doesn't understand",
					"Values can be text in double quotes, a number, true, false, null, an object or a list.",
					"This isn't a JSON value",
				);
			if (word === "")
				return fail(
					i,
					"Missing value",
					"A value was expected here.",
					"Expected a value here",
				);
			out.push(word);
			lastEnd = i += word.length;
			expecting = afterValue();
		}
	}

	const unclosed = open.at(-1);
	if (unclosed !== undefined)
		return fail(
			unclosed,
			"Missing closing bracket",
			"The data ends before this is closed. It may have been cut off when it was copied.",
			`This ${source.charAt(unclosed)} is never closed`,
		);
	if (expecting !== "nothing")
		return fail(0, "Nothing here", "There is no data to read.", "Empty");
	return { ok: true, formatted: out.join(""), properties, depth };
}
