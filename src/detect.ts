import { looksLikeBase64 } from "./base64";
import { guessDelimiter, readRows } from "./csv";
import { readHttp } from "./http-read";
import { formatJson } from "./json";
import { readJwt } from "./jwt";
import type { DataType } from "./types";
import { formatXml } from "./xml";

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
	const xml = looksLikeXml(text);
	if (xml === "yes") return { type: "xml" };
	if (looksLikeBase64(text)) return { type: "base64" };

	const sample = text.split("\n", SAMPLE_LINES).map((line) => line.trimEnd());
	const http = looksLikeHttp(sample);
	if (http === "yes") return { type: "http" };
	// "[section]" starts both a TOML file and, nearly, a JSON list.
	if (!text.startsWith("{") && looksLikeToml(sample)) return { type: "toml" };
	if (looksLikeJson(text)) return { type: "json" };

	const yaml = looksLikeYaml(sample);
	if (yaml === "yes") return { type: "yaml" };
	const csv = looksLikeCsv(sample);
	if (csv === "yes") return { type: "csv" };
	if (http === "maybe") return { type: "text", alternative: "http" };
	if (xml === "maybe") return { type: "text", alternative: "xml" };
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

const LOOKS_TAGGED = /^<[\p{L}_?!][\s\S]*>$/u;

/** Well-formed XML only, which rules out most HTML and all prose. */
function looksLikeXml(text: string): Likelihood {
	if (!LOOKS_TAGGED.test(text)) return "no";
	// Broken XML that says it is XML still counts, so its mistake can be explained.
	if (/^<\?xml\s/.test(text) || formatXml(text).ok) return "yes";
	return /^<!doctype html|^<html/i.test(text) ? "no" : "maybe";
}

/** Logs and documentation mention requests too, so look for more than that. */
function looksLikeHttp(lines: string[]): Likelihood {
	const file = readHttp(lines.join("\n"));
	if (!file) return "no";
	const { requests, unknown, notHeaders, isCertain } = file;
	const strange = unknown.length + notHeaders.length;
	const isOnlyCurl = requests.every(({ method }) => method === "curl");
	if (strange >= requests.length || isOnlyCurl) return "no";
	if (isCertain) return "yes";
	const isComplete = requests.every(({ target }) => /^https?:/.test(target));
	if (!isComplete || strange > 0) return "no";
	if (lines.some((line) => line.startsWith("###"))) return "yes";
	// A web address by itself is just that.
	return lines.some((line) => /^[A-Z]+\s+https?:/.test(line))
		? "maybe"
		: "no";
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
	/** Not allowed in YAML, but a common mistake that is worth explaining. */
	let hasTabs = false;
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
		if (line.slice(0, indent).includes("\t")) hasTabs = true;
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
	if (hasTabs) return plausible && nested ? "maybe" : "no";
	if (plausible && nested) return "yes";
	if (oddNames === 0 && (marker || (names > 1 && dataNames * 2 >= names)))
		return "yes";
	return "maybe";
}

function looksLikeCsv(lines: string[]): Likelihood {
	const text = lines.join("\n");
	const first = lines.find((line) => line !== "") ?? "";
	if (first.startsWith("|")) return "no";
	const delimiter = guessDelimiter(text);
	const widths: number[] = [];
	const reader = readRows(text, delimiter);
	let next = reader.next();
	for (; !next.done; next = reader.next())
		widths.push(next.value.cells.length);
	// A cell can still be open where the sample was cut.
	if (next.value !== true && lines.length < SAMPLE_LINES) return "no";

	const [columns = 0] = widths;
	if (columns < 2 || widths.length < 2) return "no";
	const even = widths.filter((width) => width === columns).length;
	if (even < widths.length)
		return columns > 2 && widths.length > 3 && even / widths.length >= 0.8
			? "maybe"
			: "no";
	if (delimiter === "\t") return "yes";
	// "Hello, world" and "a;" are prose and code rather than columns.
	const rows = lines.filter((line) => line !== "");
	if (columns === 2 && rows.every((row) => row.endsWith(delimiter)))
		return "no";
	const isSpaced = rows.every((row) => row.includes(`${delimiter} `));
	const isThin = columns === 2 && widths.length === 2 && /\s/.test(first);
	return isSpaced || isThin ? "maybe" : "yes";
}
