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
	test("describes an object", () => {
		const result = read('{"id":1,"tags":["a"],"owner":{"name":"Aino"}}');
		expect(result.summary).toBe(
			"An object with 3 properties at the top and 4 in total.",
		);
		expect(facts(result)).toMatchObject({
			Size: "45 bytes",
			Lines: "1",
			Properties: "4",
			"Deepest nesting": "2 levels",
			id: "number",
			tags: "list of 1",
			owner: "object, 1 property",
		});
	});

	test("describes what the items of a list share", () => {
		const result = read('[{"a":null,"b":1},{"a":"x","b":2},{"b":3}]');
		expect(result.summary).toBe("A list of 3 objects.");
		expect(facts(result)).toMatchObject({
			a: "text or null, missing in 1",
			b: "number",
		});
	});

	test("counts mixed items", () => {
		expect(facts(read('[1,"a",{},null,true,[]]'))).toMatchObject({
			Numbers: "1",
			Text: "1",
			Objects: "1",
			Null: "1",
			"True or false": "1",
			Lists: "1",
		});
	});

	test("points to the line with a mistake", () => {
		const result = read('{\n  "a": 1,\n}');
		expect(result.summary).toBe(
			"But line 2 has a mistake, so it can't be read.",
		);
		expect(result.outputs[0]?.error).toEqual({
			line: 2,
			message: "Remove this comma",
		});
	});

	test("ignores a byte order mark", () => {
		expect(read('\uFEFF{"a":1}').summary).toBe(
			"An object with 1 property.",
		);
	});
});

describe("JWT", () => {
	test("says when it expired", () => {
		const result = read(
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
	])("%j: %s", (claims, summary) => {
		expect(read(makeJwt(claims)).summary).toBe(summary);
	});

	test("shows times it can't use as ordinary claims", () => {
		expect(facts(read(makeJwt({ exp: 1e20 })))).toMatchObject({
			exp: "100000000000000000000",
		});
	});

	test("warns that the signature isn't checked", () => {
		const note = (header: object) =>
			read(makeJwt({}, header)).sections.at(-1);
		expect(note({ alg: "HS256" })).toMatchObject({
			strong: "Not verified.",
		});
		expect(note({ alg: "none" })).toMatchObject({ strong: "Not signed." });
	});
});

describe("Base64", () => {
	test("explains the JSON inside", () => {
		const result = read(base64('{"a":1}'));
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

	test("names binary data", () => {
		const png = new Uint8Array([
			0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13,
		]);
		expect(facts(read(base64(png)))).toMatchObject({
			"Decoded size": "12 bytes",
			Contains: "PNG image",
		});
	});

	test("keeps text in other languages", () => {
		expect(read(base64("Hyvää päivää")).outputs[0]?.text).toBe(
			"Hyvää päivää",
		);
	});
});

describe("plain text", () => {
	test("offers a likely alternative", () => {
		expect(read("- buy milk\n- call Jonas")).toMatchObject({
			type: "text",
			alternative: "yaml",
			summary: "It could be YAML, but it reads more like ordinary text.",
		});
	});
});

describe("picking a type by hand", () => {
	test("always gets an answer", () => {
		expect(read("hello there", "json").summary).toStartWith("But line 1");
		expect(read("hello there", "jwt").sections[0]?.kind).toBe("problem");
		expect(read("héllo!", "base64").sections[0]?.kind).toBe("problem");
		expect(read('{"a":1}', "text").type).toBe("text");
		expect(read("a: 1", "yaml").type).toBe("yaml");
	});
});
