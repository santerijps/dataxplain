import { describe, expect, test } from "bun:test";
import { formatJson } from "../src/json";

const format = (source: string) => {
	const result = formatJson(source);
	if (!result.ok) throw new Error(result.error.title);
	return result;
};
const failure = (source: string) => {
	const result = formatJson(source);
	if (result.ok) throw new Error("Expected a mistake");
	return { title: result.error.title, at: source.slice(result.error.offset) };
};
const parses = (source: string) => {
	try {
		JSON.parse(source);
		return true;
	} catch {
		return false;
	}
};

describe("formatJson", () => {
	test("lays out nested data like JSON.stringify", () => {
		const value = {
			a: [1, { b: [] }, {}],
			c: { d: null },
			e: "x\n",
			f: [[2]],
		};
		expect(format(JSON.stringify(value)).formatted).toBe(
			JSON.stringify(value, null, 2),
		);
	});

	test("never changes values", () => {
		expect(
			format('[12345678901234567890,1.0,1e5,"\\u00e4"]').formatted,
		).toBe('[\n  12345678901234567890,\n  1.0,\n  1e5,\n  "\\u00e4"\n]');
		expect(format('{"a":1,"a":2}').formatted).toBe(
			'{\n  "a": 1,\n  "a": 2\n}',
		);
	});

	test("counts properties and depth", () => {
		expect(format('{"a":{"b":[{"c":1}]}}')).toMatchObject({
			properties: 3,
			depth: 4,
		});
	});

	test("survives extreme nesting", () => {
		const deep = "[".repeat(100_000) + "]".repeat(100_000);
		expect(format(deep).depth).toBe(100_000);
	});

	test.each([
		['{"a":1,}', "Extra comma", ",}"],
		["[1,2,]", "Extra comma", ",]"],
		['{"a":1 "b":2}', "Missing comma", '1 "b":2}'],
		['{"a" 1}', "Missing colon", '" 1}'],
		["{'a':1}", "Single quotes", "'a':1}"],
		["{a:1}", "Name without quotes", "a:1}"],
		['{"a":True}', "Value that JSON doesn't understand", "True}"],
		['{"a":}', "Missing value", "}"],
		["[01]", "Value that JSON doesn't understand", "01]"],
		['{"a":[1}', "Mismatched bracket", "}"],
		['{"a":[1', "Missing closing bracket", "[1"],
		['{"a":"b}', "Missing closing quote", '"b}'],
		['["\\x"]', "Backslash that JSON doesn't understand", '\\x"]'],
		['["\t"]', "Invisible character inside text", '\t"]'],
		["[1] // done", "More text after the end", "// done"],
		["[1, // one\n2]", "Comment", "// one\n2]"],
		["{,}", "Missing property name", ",}"],
	])("explains the mistake in %j", (source, title, at) => {
		expect(failure(source)).toEqual({ title, at });
	});

	test("agrees with JSON.parse about what is valid", () => {
		// A fixed seed keeps failures repeatable.
		let seed = 42;
		const random = (max: number) => {
			seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
			return Math.floor((seed / 2_147_483_648) * max);
		};
		const pieces = [
			..."{}[],:\"\\ -0.1eE+\n\t'/",
			'"a"',
			"true",
			"null",
			"12",
			'"a":1',
			"\\u00e4",
			"\u00a0",
		];
		const bases = ['{"a":[1,{"b":null}],"c":"d"}', "[[],{},-1.5e3]", ""];
		for (let i = 0; i < 50_000; i++) {
			let source = bases[random(bases.length)] ?? "";
			for (let edits = random(5) + 1; edits > 0; edits--) {
				const at = random(source.length + 1);
				const piece = pieces[random(pieces.length)] ?? "";
				source =
					source.slice(0, at) + piece + source.slice(at + random(3));
			}
			const result = formatJson(source);
			if (result.ok !== parses(source))
				throw new Error(`Disagrees on ${JSON.stringify(source)}`);
			if (result.ok)
				expect(JSON.parse(result.formatted)).toEqual(
					JSON.parse(source),
				);
		}
	});
});
