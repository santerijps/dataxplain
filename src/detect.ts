import { looksLikeBase64 } from "./base64";
import { formatJson } from "./json";
import { readJwt } from "./jwt";
import type { DataType } from "./types";

export interface Detection {
	type: DataType;
	/** Another type it could reasonably be, offered but not assumed. */
	alternative?: DataType;
}

type Likelihood = "yes" | "maybe" | "no";

/** Line-based formats are judged by their first lines, which keeps large pastes fast. */
const SAMPLE_LINES = 2000;

/**
 * Works out what the data is. A confident wrong answer is the worst outcome, so
 * anything doubtful is plain text, with the runner-up as an alternative.
 */
export function detect(source: string): Detection {
	const text = source.trim();
	if (text === "") return { type: "text" };
	if (readJwt(text)) return { type: "jwt" };
	if (looksLikeXml(text)) return { type: "xml" };
	if (looksLikeBase64(text)) return { type: "base64" };

	const sample = text.split("\n", SAMPLE_LINES).map((line) => line.trimEnd());
	// "[section]" starts both a TOML file and, nearly, a JSON list.
	if (!text.startsWith("{") && looksLikeToml(sample)) return { type: "toml" };
	if (looksLikeJson(text)) return { type: "json" };

	const yaml = looksLikeYaml(sample);
	if (yaml === "yes") return { type: "yaml" };
	const csv = looksLikeCsv(sample);
	if (csv === "yes") return { type: "csv" };
	if (yaml === "maybe") return { type: "text", alternative: "yaml" };
	if (csv === "maybe") return { type: "text", alternative: "csv" };
	return { type: "text" };
}

function looksLikeJson(text: string): boolean {
	// Broken JSON still counts, so that its mistake can be explained.
	if (/^\{\s*(?:["'}]|\/[/*]|[\w$]+\s*:)/.test(text)) return true;
	if (/^\[\s*(?:["{]|\/[/*])/.test(text)) return true;
	if (/^\[[\s\S]*\]$/.test(text)) return formatJson(text).ok;
	return text.length > 1 && text.startsWith('"') && formatJson(text).ok;
}

/** True when tags are balanced, which rules out most HTML and all prose. */
function looksLikeXml(text: string): boolean {
	if (!/^<[\w?!]/.test(text) || !text.endsWith(">")) return false;
	if (/^<\?xml\s/.test(text)) return true;
	const tags =
		/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([\p{L}_][\p{L}\p{N}_:.-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gu;
	const open: string[] = [];
	let elements = 0;
	for (const [tag, slash, name] of text.matchAll(tags)) {
		if (!name) continue;
		if (slash) {
			if (open.pop() !== name) return false;
		} else {
			// Only one element can be at the top.
			if (open.length === 0 && elements > 0) return false;
			elements++;
			if (!tag.endsWith("/>")) open.push(name);
		}
	}
	return elements > 0 && open.length === 0;
}

const TOML_HEADER = /^\[{1,2}\s*[\w."' -]+\s*\]{1,2}\s*(?:#.*)?$/;
const TOML_PAIR =
	/^(?:[\w-]+|"[^"]*"|'[^']*')(?:\s*\.\s*(?:[\w-]+|"[^"]*"|'[^']*'))*\s*=\s*(.+)$/;
const TOML_VALUE =
	/^(?:"|'|\[|\{|(?:true|false|[+-]?(?:inf|nan)|[+-]?\d[\w.:+-]*(?: \d[\d:.]*\S*)?)\s*(?:#.*)?$)/;

function looksLikeToml(lines: string[]): boolean {
	let pairs = 0;
	let headers = 0;
	let brackets = 0;
	let quotes = "";
	for (const line of lines) {
		const text = line.trim();
		if (quotes) {
			if (text.includes(quotes)) quotes = "";
			continue;
		}
		if (text === "" || text.startsWith("#")) continue;
		if (brackets > 0) {
			brackets += countBrackets(text);
			continue;
		}
		if (TOML_HEADER.test(text)) {
			headers++;
			continue;
		}
		const value = TOML_PAIR.exec(text)?.[1];
		if (value === undefined || !TOML_VALUE.test(value)) return false;
		pairs++;
		const triple = /^("""|''')/.exec(value)?.[1];
		if (triple && !value.slice(3).includes(triple)) quotes = triple;
		else brackets = countBrackets(value);
	}
	return pairs > 0 && pairs + headers > 1;
}

function countBrackets(text: string): number {
	const bare = text.replace(/"(?:\\.|[^"\\])*"|'[^']*'|#.*$/g, "");
	return (
		(bare.match(/[[{]/g)?.length ?? 0) - (bare.match(/[\]}]/g)?.length ?? 0)
	);
}

const YAML_PAIR =
	/^("(?:\\.|[^"\\])*"|'[^']*'|[^\s"'[\]{},#&*!|>%@`][^#]*?)\s*:(?:\s+(.*))?$/;

function looksLikeYaml(lines: string[]): Likelihood {
	let marker = false;
	let nested = false;
	let names = 0;
	/** Names that people write in data rather than in prose. */
	let dataNames = 0;
	let oddNames = 0;
	let items = 0;
	/** Indentation of a name still waiting for its value. */
	let waiting = -1;
	/** Indentation of the name that owns a block of text. */
	let block = -1;

	for (const line of lines) {
		const text = line.trim();
		if (text === "") continue;
		const indent = line.length - line.trimStart().length;
		if (block >= 0 && indent > block) continue;
		block = -1;
		if (text.startsWith("#")) continue;
		if (line.slice(0, indent).includes("\t")) return "no";
		if (/^---(?:\s|$)/.test(line)) {
			marker = true;
			continue;
		}
		const body = text.replace(/^(?:-\s+)+/, "");
		const isItem = body !== text || text === "-";
		const pair = YAML_PAIR.exec(body);
		if (pair) {
			const [, name = "", value = ""] = pair;
			// "a: b: c" isn't valid YAML, but is common in logs.
			if (/^[^"'[{|>&*!#][^#]*:\s/.test(value)) return "no";
			// Code, such as "def total(x):", rather than a name.
			if (/[()=;]/.test(name)) return "no";
			names++;
			if (!/^["']|^[\w.$/~<-][\w.$@/~*<>{}:-]*$/.test(name)) oddNames++;
			else if (/^["'a-z_$./~<]/.test(name)) dataNames++;
			if (waiting >= 0 && indent > waiting) nested = true;
			waiting = value === "" || value.startsWith("&") ? indent : -1;
			if (/^[|>][+\-\d]*(?:\s+#.*)?$/.test(value)) block = indent;
		} else if (
			!isItem &&
			!(indent > 0 && names > 0) &&
			!/^[\]}]/.test(text)
		) {
			return "no";
		}
		if (isItem) {
			items++;
			if (waiting >= 0 || (pair && names > 1)) nested = true;
			if (!pair) waiting = -1;
		}
	}

	if (names === 0) return items > 1 ? "maybe" : "no";
	const plausible = dataNames > 0 && oddNames * 2 <= names;
	if (plausible && nested) return "yes";
	if (oddNames === 0 && (marker || (names > 1 && dataNames * 2 >= names)))
		return "yes";
	return "maybe";
}

function looksLikeCsv(lines: string[]): Likelihood {
	const rows = lines.filter((line) => line !== "");
	const [first = ""] = rows;
	if (rows.length < 2 || /^\s*\|/.test(first)) return "no";
	let best: Likelihood = "no";
	for (const delimiter of ["\t", ",", ";", "|"]) {
		const columns = splitRow(first, delimiter);
		if (columns.length < 2) continue;
		if (!haveSameColumns(lines, delimiter, columns.length)) continue;
		// "Hello, world" and "a;" are prose and code rather than columns.
		const isSpaced = rows.every((row) => row.includes(`${delimiter} `));
		const isTrailing = rows.every((row) => row.endsWith(delimiter));
		const isThin = columns.length === 2 && rows.length === 2;
		if (isTrailing && columns.length === 2) continue;
		if (delimiter === "\t" || (!isSpaced && !(isThin && /\s/.test(first))))
			return "yes";
		best = "maybe";
	}
	return best;
}

function haveSameColumns(
	lines: string[],
	delimiter: string,
	expected: number,
): boolean {
	// Quoted cells may contain line breaks, so join lines until quotes are balanced.
	let pending = "";
	for (const line of lines) {
		const row = pending === "" ? line : `${pending}\n${line}`;
		if (row === "") continue;
		if ((row.split('"').length - 1) % 2 === 1) {
			if (row.length > 100_000) return false;
			pending = row;
			continue;
		}
		pending = "";
		if (splitRow(row, delimiter).length !== expected) return false;
	}
	// A cell can still be open where the sample was cut.
	return pending === "" || lines.length === SAMPLE_LINES;
}

function splitRow(row: string, delimiter: string): string[] {
	return row.replace(/"(?:[^"]|"")*"/g, "").split(delimiter);
}
