import { describe, expect, test } from "bun:test";
import { explain } from "../src/explain";
import type { Explanation } from "../src/types";
import { makeJwt } from "./samples";

const NOW = Date.UTC(2026, 11, 22, 13);
const HOUR = 3600;
const seconds = NOW / 1000;
const read = (source: string, type?: Explanation["type"]) =>
	explain(source, { type, now: NOW, timeZone: "UTC" });

/** Every label and value, flattened for easy comparison. */
const facts = ({ sections }: Explanation) =>
	Object.fromEntries(
		sections.flatMap((section) =>
			"facts" in section
				? section.facts.map(({ label, value }) => [label, value])
				: [],
		),
	);
const base64 = (data: string | Uint8Array) =>
	Buffer.from(data).toString("base64");

describe("JSON", () => {
	test("describes an object", async () => {
		const result = await read(
			'{"id":1,"tags":["a"],"owner":{"name":"Aino"}}',
		);
		expect(result.summary).toBe(
			"An object with 3 properties at the top and 4 in total.",
		);
		expect(facts(result)).toMatchObject({
			Size: "45 bytes",
			Lines: "1",
			Properties: "4",
			"Deepest nesting": "2 levels",
			id: "1",
			tags: "a",
			owner: "name",
		});
	});

	test("shows a short look at each value, with its type", async () => {
		const result = await read(
			JSON.stringify({
				note: "x".repeat(200),
				empty: "",
				items: [{ sku: "A", qty: 1 }],
				codes: [1, 2, 3, 4, 5],
				nested: [[1]],
			}).replace("{", '{"id":12345678901234567890,'),
		);
		expect(result.sections[0]).toMatchObject({
			facts: [
				{ label: "id", value: "number" },
				{ label: "note", value: `${"x".repeat(100)} …`, note: "text" },
				{ label: "empty", value: "text" },
				{ label: "items", value: "sku, qty", note: "list of 1" },
				{ label: "codes", value: "1, 2, 3, 4 …", note: "list of 5" },
				{ label: "nested", value: "list of 1" },
			],
		});
	});

	test("describes what the items of a list share", async () => {
		const result = await read('[{"a":null,"b":1},{"a":"x","b":2},{"b":3}]');
		expect(result.summary).toBe("A list of 3 objects.");
		expect(facts(result)).toMatchObject({
			a: "text or null, missing in 1",
			b: "number",
		});
	});

	test("counts mixed items", async () => {
		expect(facts(await read('[1,"a",{},null,true,[]]'))).toMatchObject({
			Numbers: "1",
			Text: "1",
			Objects: "1",
			Null: "1",
			"True or false": "1",
			Lists: "1",
		});
	});

	test("points to the line with a mistake", async () => {
		const result = await read('{\n  "a": 1,\n}');
		expect(result.summary).toBe(
			"Line 2 has a mistake, so it can't be read.",
		);
		expect(result.outputs[0]?.error).toEqual({
			line: 2,
			message: "Remove this comma",
		});
	});

	test("ignores a byte order mark", async () => {
		expect((await read('\uFEFF{"a":1}')).summary).toBe(
			"An object with 1 property.",
		);
	});
});

describe("JWT", () => {
	test("says when it expired", async () => {
		const result = await read(
			makeJwt({
				iss: "https://auth.example.com",
				aud: ["orders", "refunds"],
				scope: "read write",
				plan: "pro",
				iat: seconds - 4 * HOUR,
				exp: seconds - 3 * HOUR,
			}),
		);
		expect(result.summary).toBe("It expired 3 hours ago.");
		expect(facts(result)).toEqual({
			Issued: "22 Dec 2026, 09:00 UTC",
			Expired: "22 Dec 2026, 10:00 UTC",
			"Issued by": "https://auth.example.com",
			"Meant for": "orders, refunds",
			Permissions: "read, write",
			plan: "pro",
		});
		expect(result.sections[0]).toMatchObject({
			filled: 0.25,
			start: "Valid for 1 hour",
		});
	});

	test.each([
		[{ exp: seconds + 2 * HOUR }, "It expires in 2 hours."],
		[{ exp: seconds }, "It expired 0 seconds ago."],
		[{ sub: "1" }, "It never expires."],
		[{ nbf: seconds + HOUR }, "It isn't valid yet. It starts in 1 hour."],
		[{ exp: "soon" }, "It never expires."],
	])("%j: %s", async (claims, summary) => {
		expect((await read(makeJwt(claims))).summary).toBe(summary);
	});

	test("shows times it can't use as ordinary claims", async () => {
		expect(facts(await read(makeJwt({ exp: 1e20 })))).toMatchObject({
			exp: "100000000000000000000",
		});
	});

	test("names what the token is for, if it's short", async () => {
		const summary = async (aud: unknown) =>
			(await read(makeJwt({ aud }))).summary;
		expect(await summary("orders")).toBe(
			"A token for orders. It never expires.",
		);
		expect(await summary("x".repeat(41))).toBe("It never expires.");
	});

	test("keeps the parts as they were pasted", async () => {
		const token = makeJwt({ sub: "1" });
		expect((await read(`Bearer ${token}`)).token?.join(".")).toBe(token);
	});

	test("warns that the signature isn't checked", async () => {
		const note = async (header: object) =>
			(await read(makeJwt({}, header))).sections.at(-1);
		expect(await note({ alg: "HS256" })).toMatchObject({
			strong: "Not verified.",
		});
		expect(await note({ alg: "none" })).toMatchObject({
			strong: "Not signed.",
		});
	});
});

describe("Base64", () => {
	test("explains the JSON inside", async () => {
		const result = await read(base64('{"a":1}'));
		expect(result).toMatchObject({
			type: "base64",
			suffix: "containing JSON",
			summary: "An object with 1 property.",
		});
		expect(result.outputs[0]).toMatchObject({
			title: "Decoded content",
			text: '{\n  "a": 1\n}',
		});
	});

	test("names binary data", async () => {
		const png = new Uint8Array([
			0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13,
		]);
		expect(facts(await read(base64(png)))).toMatchObject({
			"Decoded size": "12 bytes",
			Contains: "PNG image",
		});
	});

	test("keeps text in other languages", async () => {
		expect((await read(base64("Hyvää päivää"))).outputs[0]?.text).toBe(
			"Hyvää päivää",
		);
	});
});

describe("plain text", () => {
	test("offers a likely alternative", async () => {
		expect(await read("- buy milk\n- call Jonas")).toMatchObject({
			type: "text",
			alternative: "yaml",
			summary: "It could be YAML, but not clearly enough to be sure.",
		});
	});
});

describe("picking a type by hand", () => {
	test("always gets an answer", async () => {
		expect((await read("hello there", "json")).summary).toStartWith(
			"Line 1",
		);
		expect((await read("hello there", "jwt")).sections[0]?.kind).toBe(
			"problem",
		);
		expect((await read("héllo!", "base64")).sections[0]?.kind).toBe(
			"problem",
		);
		expect((await read('{"a":1}', "text")).type).toBe("text");
		expect((await read("a: 1", "yaml")).type).toBe("yaml");
	});
});

describe("YAML", () => {
	test("describes a document without touching it", async () => {
		const source =
			"# note\nid: 12345678901234567890\nowner: &o\n  name: Aino\nother: *o\n";
		const result = await read(source);
		expect(result.summary).toBe(
			"An object with 3 properties at the top and 4 in total.",
		);
		expect(facts(result)).toMatchObject({ Documents: "1", id: "number" });
		expect(result.outputs[0]?.text).toBe(source);
	});

	test("compares several documents", async () => {
		const result = await read("kind: A\nn: 1\n---\nkind: B\n");
		expect(result.summary).toBe("2 documents in one, separated by ---.");
		expect(facts(result)).toMatchObject({
			kind: "text",
			n: "number, missing in 1",
		});
	});

	test.each([
		["a:\n\t- x", 2, "Tab used for indentation"],
		["a: 1\nb: 2\na: 3", 3, "Repeated name"],
		["a: 1\nb: [1, 2", 2, "Missing closing bracket"],
		["a: 1\nb: 'x", 2, "Missing closing quote"],
		["a: *nope", 1, "Unknown reference"],
		["a: b: c", 1, "Unexpected text or indentation"],
		["a: 1\n b: 2", 2, "Unexpected text or indentation"],
	])("explains the mistake in %j", async (source, line, title) => {
		const result = await read(source, "yaml");
		expect(result.outputs[0]?.error?.line).toBe(line);
		expect(result.sections[0]).toMatchObject({
			strong: `${title} on line ${line}.`,
		});
	});

	test("survives references that multiply", async () => {
		const lines = ["a0: &a0 [x, x]"];
		for (let i = 1; i < 40; i++)
			lines.push(`a${i}: &a${i} [*a${i - 1}, *a${i - 1}]`);
		expect((await read(lines.join("\n"), "yaml")).type).toBe("yaml");
	});
});

describe("TOML", () => {
	test("describes a file without touching it", async () => {
		const source =
			'big = 12345678901234567890\nwhen = 2026-12-22\ntext = """\n[not.a.table]\n"""\n\n[a]\nlist = [\n  [1],\n]\n[[b.c]] # note\nx = 1\n';
		const small = source.replace(
			"12345678901234567890",
			"9223372036854775807",
		);
		const result = await read(small);
		expect(facts(result)).toMatchObject({
			Tables: "2",
			Properties: "8",
			big: "9223372036854775807",
			when: "date or time",
			a: "list",
		});
		expect(result.outputs[0]?.text).toBe(small);
	});

	test.each([
		["a = 1\na = 2", 2, "Repeated name"],
		["a = 1\nb = foo", 2, "Value that TOML doesn't understand"],
		["a = 'x", 1, "Missing closing quote"],
		["a = 01", 1, "Number starting with zero"],
		["a = [1\nb = 2", 2, "Missing comma or closing bracket"],
		["a b = 1", 1, "Name that TOML doesn't understand"],
	])("explains the mistake in %j", async (source, line, title) => {
		const result = await read(source, "toml");
		expect(result.sections[0]).toMatchObject({
			strong: `${title} on line ${line}.`,
		});
	});
});

describe("XML", () => {
	test("counts what is inside", async () => {
		const result = await read(
			'<?xml version="1.0"?><feed xmlns="urn:a" xml:lang="en"><entry id="1"/><entry id="2"><b/></entry></feed>',
		);
		expect(result.summary).toBe("An Atom feed with 4 elements.");
		expect(facts(result)).toMatchObject({
			"Root element": "feed",
			Elements: "4",
			Attributes: "3",
			"Deepest nesting": "3 levels",
			Namespaces: "1",
			entry: "2",
		});
	});
});

describe("CSV", () => {
	const columns = (result: Explanation) =>
		result.sections.flatMap((section) =>
			section.kind === "columns" ? section.columns : [],
		);

	test("describes each column", async () => {
		const result = await read(
			"id;zip;price;on;paid;note\n1;00100;2,50;2026-12-01;true;\n2;33100;3;2026-12-02;false;x\n",
		);
		expect(result.summary).toBe(
			"2 rows and 6 columns, separated by semicolons.",
		);
		expect(facts(result)).toMatchObject({ "Header row": "Yes" });
		expect(columns(result)).toEqual([
			{ name: "id", type: "whole number", blank: "0" },
			{ name: "zip", type: "text", blank: "0" },
			{ name: "price", type: "number", blank: "0" },
			{ name: "on", type: "date", blank: "0" },
			{ name: "paid", type: "true or false", blank: "0" },
			{ name: "note", type: "text", blank: "1" },
		]);
	});

	test("notices when there is no header", async () => {
		const result = await read("1,a,x\n2,b,y\n3,c,z");
		expect(facts(result)).toMatchObject({ Rows: "3", "Header row": "No" });
		expect(columns(result)[0]?.name).toBe("Column 1");
	});

	test("points out uneven rows but still shows the table", async () => {
		const result = await read('a,b\n1,"x\ny"\n3\n4,5,6', "csv");
		expect(result.sections[0]).toMatchObject({
			strong: "2 rows have a different number of cells.",
			text: "Most should have 2, but line 4 has 1, line 5 has 3.",
		});
		expect(result.outputs[0]?.table?.rowStarts).toHaveLength(3);
	});

	test("explains an unclosed quote", async () => {
		expect((await read('a,b\n1,"x\n', "csv")).outputs[0]?.error?.line).toBe(
			2,
		);
	});
});
