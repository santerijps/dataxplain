import type { ComponentChildren } from "preact";
import type { Language } from "./types";

type Style = "name" | "text" | "literal" | "mark";
type Rule = [style: Style, pattern: string];

const NUMBER =
	"0x[\\da-fA-F]+|\\d{4}-\\d{2}-\\d{2}(?:[T ][\\d:.Z+-]+)?|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?";
const LITERAL = `(?<![\\w.+-])(?:[+-]?(?:${NUMBER})|true|false|null)(?![\\w.+-])`;
const DOUBLE_QUOTED = '"(?:\\\\.|[^"\\\\])*"?';
const SINGLE_QUOTED = "'[^']*'?";

/** The first rule that matches wins. Everything else is left plain. */
const RULES: Record<Exclude<Language, "text">, Rule[]> = {
	json: [
		["name", '"(?:\\\\.|[^"\\\\])*"(?=\\s*:)'],
		["text", DOUBLE_QUOTED],
		["literal", LITERAL],
		["mark", "[{}[\\],:]+"],
	],
	yaml: [
		["mark", "(?<=^|\\s)#.*$|^---.*$|^\\s*(?:-\\s+)+|^\\s*-$"],
		[
			"name",
			`(?<=^\\s*(?:-\\s+)*|[{,]\\s*)(?:"[^"]*"|'[^']*'|[^\\s"'#{}[\\],&*!|>%@-][^#{}[\\],]*?|-[^\\s#:]+)(?=\\s*:(?:\\s|$))`,
		],
		["text", `(?<=[:[{,-]\\s*)(?:${DOUBLE_QUOTED}|${SINGLE_QUOTED})`],
		["literal", `${LITERAL}(?=\\s*(?:$|[,\\]}]|\\s#))|~(?=\\s*$)`],
		["mark", ":(?=\\s|$)|[{}[\\],]|(?<=:\\s+)[|>][+\\-\\d]*(?=\\s*$)"],
		[
			"text",
			"(?<=(?::|^\\s*-|[[,])\\s+)[^\\s\"'{}[\\],#&*!|>][^#{}[\\]]*?(?=\\s*(?:$|\\s#|[,}\\]]))",
		],
	],
	toml: [
		["name", "^\\s*\\[{1,2}[^\\]=]+\\]{1,2}(?=\\s*(?:#|$))"],
		[
			"name",
			`(?<=^\\s*|[{,]\\s*)(?:[\\w.-]+|"[^"]*"|'[^']*')(?:\\s*\\.\\s*(?:[\\w-]+|"[^"]*"|'[^']*'))*(?=\\s*=)`,
		],
		["text", `"""|'''|${DOUBLE_QUOTED}|${SINGLE_QUOTED}`],
		["mark", "#.*$"],
		["literal", LITERAL],
		["mark", "[{}[\\],=]+"],
	],
	xml: [
		[
			"mark",
			"<!--.*?(?:-->|$)|<\\?.*?(?:\\?>|$)|<!\\[CDATA\\[|\\]\\]>|<!DOCTYPE[^>]*>?",
		],
		["name", "</?[^\\s<>/=\"']+|/?>"],
		["literal", "(?<=\\s)[^\\s<>/=\"']+(?=\\s*=\\s*[\"'])"],
		["text", "(?<==\\s*)(?:\"[^\"]*\"|'[^']*')"],
	],
};

const compiled = Object.fromEntries(
	Object.entries(RULES).map(([language, rules]) => [
		language,
		{
			styles: rules.map(([style]) => style),
			pattern: new RegExp(
				rules.map(([, pattern]) => `(${pattern})`).join("|"),
				"g",
			),
		},
	]),
);

/** Colours one line at a time, which is what lets huge files scroll smoothly. */
export function highlight(
	line: string,
	language: Language,
): ComponentChildren[] {
	const rules = compiled[language];
	if (!rules) return [line];
	const parts: ComponentChildren[] = [];
	let end = 0;
	for (const match of line.matchAll(rules.pattern)) {
		const rule = match.findIndex(
			(group, i) => i > 0 && group !== undefined,
		);
		if (match.index > end) parts.push(line.slice(end, match.index));
		parts.push(<span class={rules.styles[rule - 1]}>{match[0]}</span>);
		end = match.index + match[0].length;
	}
	parts.push(line.slice(end));
	return parts;
}
