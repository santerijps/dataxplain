import { expect, test } from "bun:test";
import type { VNode } from "preact";
import { highlight } from "../src/highlight";
import type { Language } from "../src/types";

const styles = (line: string, language: Language) =>
	highlight(line, language)
		.filter((part) => typeof part === "object")
		.map((part) => {
			const { props } = part as VNode<{
				class: string;
				children: string;
			}>;
			return `${props.class}:${props.children.trim()}`;
		});

test.each<[Language, string, string[]]>([
	[
		"json",
		'"a": [1, "x"]',
		[
			'name:"a"',
			"mark::",
			"mark:[",
			"literal:1",
			"mark:,",
			'text:"x"',
			"mark:]",
		],
	],
	[
		"yaml",
		"  - port: 80 # web",
		["mark:-", "name:port", "mark::", "literal:80", "mark:# web"],
	],
	[
		"yaml",
		"url: https://a.example:1/x",
		["name:url", "mark::", "text:https://a.example:1/x"],
	],
	["yaml", "tag: 1.27-alpine", ["name:tag", "mark::", "text:1.27-alpine"]],
	["toml", 'a.b = "x" # y', ["name:a.b", "mark:=", 'text:"x"', "mark:# y"]],
	["toml", "[[routes]]", ["name:[[routes]]"]],
	[
		"xml",
		'<a x="1">t</a>',
		["name:<a", "literal:x", 'text:"1"', "name:>", "name:</a", "name:>"],
	],
	["text", "a: 1", []],
])("%s: %s", (language, line, expected) => {
	expect(styles(line, language)).toEqual(expected);
});

test("never loses a character", () => {
	const line = `- "a\\"b": {x: 'y', z: ~} # [1] <b c="d">&amp;</b> = 1`;
	for (const language of ["json", "yaml", "toml", "xml", "text"] as const) {
		const text = highlight(line, language)
			.map((part) =>
				typeof part === "string"
					? part
					: (part as VNode<{ children: string }>).props.children,
			)
			.join("");
		expect(text).toBe(line);
	}
});
