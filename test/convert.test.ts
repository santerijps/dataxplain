import { describe, expect, test } from "bun:test";
import { load, YAML11_SCHEMA } from "js-yaml";
import { convert } from "../src/convert";
import { Changes, type Data } from "../src/data";
import { readCsvData } from "../src/csv-data";
import { readJsonData, writeJson } from "../src/json-data";
import { readTomlData } from "../src/toml";
import { writeToml } from "../src/toml-write";
import type { Format } from "../src/types";
import { readYamlData } from "../src/yaml";
import { writeYaml } from "../src/yaml-write";

const run = async (source: string, from: Format, to: Format) => {
	const result = await convert(source, from, to);
	if (!result.ok) throw new Error(result.reason);
	return {
		text: result.output.text,
		changes: result.changes.map(({ text, names }) =>
			names.length > 0 ? `${text}: ${names.join(", ")}` : text,
		),
	};
};
const reason = async (source: string, from: Format, to: Format) => {
	const result = await convert(source, from, to);
	return result.ok ? undefined : result.reason;
};

const config = {
	service: "checkout-api",
	version: "2.14.0",
	debug: false,
	database: { host: "db.internal", pool: { min: 2, max: 20 } },
	regions: ["eu-north-1", "NO"],
	routes: [{ path: "/orders", timeout: 45.5 }, { path: "/refunds" }],
};

describe("what each format looks like", () => {
	test("YAML", async () => {
		expect(await run(JSON.stringify(config), "json", "yaml")).toEqual({
			text: `service: checkout-api
version: "2.14.0"
debug: false
database:
  host: db.internal
  pool:
    min: 2
    max: 20
regions:
  - eu-north-1
  - "NO"
routes:
  - path: /orders
    timeout: 45.5
  - path: /refunds
`,
			changes: [],
		});
	});

	test("TOML", async () => {
		expect(await run(JSON.stringify(config), "json", "toml")).toEqual({
			text: `service = "checkout-api"
version = "2.14.0"
debug = false
regions = ["eu-north-1", "NO"]

[database]
host = "db.internal"

[database.pool]
min = 2
max = 20

[[routes]]
path = "/orders"
timeout = 45.5

[[routes]]
path = "/refunds"
`,
			changes: [],
		});
	});

	test("CSV", async () => {
		const people = [
			{
				id: 1,
				name: 'Aino "A"',
				address: { city: "Tampere" },
				tags: ["a", "b"],
				boss: null,
			},
			{
				id: 2,
				name: "Jonas",
				address: { city: "Bergen" },
				tags: [],
				zip: "00100",
			},
			{ id: 3, name: "7", address: {}, tags: [] },
		];
		expect(await run(JSON.stringify(people), "json", "csv")).toEqual({
			text: `id,name,address.city,tags,boss,zip,address
1,"Aino ""A""",Tampere,"[""a"",""b""]",,,
2,Jonas,Bergen,[],,00100,
3,7,,[],,,{}`,
			changes: [
				"Nested objects are spread over columns of their own: address",
				"Lists are written as JSON inside a cell: tags, address",
				"CSV has no null, so it becomes a blank cell: boss",
				"Text that looks like a number, true or false can't be told apart from the real thing: name",
				"Missing values become blank cells: zip, address, boss, address.city",
			],
		});
	});

	test("long text", async () => {
		const source = '{"script":"echo hi\\n\\nmake\\n","end":"a\\nb"}';
		expect((await run(source, "json", "yaml")).text).toBe(
			"script: |\n  echo hi\n\n  make\nend: |-\n  a\n  b\n",
		);
		expect((await run(source, "json", "toml")).text).toBe(
			'script = """\necho hi\n\nmake\n"""\nend = """\na\nb"""\n',
		);
	});
});

describe("nothing is lost silently", () => {
	const numbers =
		'{"id": 12345678901234567890, "price": 1.10, "2": 1, "1": 2}';

	test("numbers and the order of names stay exact", async () => {
		const yaml = await run(numbers, "json", "yaml");
		expect(yaml.text).toBe(
			'id: 12345678901234567890\nprice: 1.10\n"2": 1\n"1": 2\n',
		);
		expect(JSON.parse((await run(yaml.text, "yaml", "json")).text)).toEqual(
			JSON.parse(numbers),
		);
		expect((await run(yaml.text, "yaml", "json")).text).toContain(
			"12345678901234567890",
		);
	});

	test("TOML says what doesn't fit", async () => {
		expect(
			await run(
				'{"id": 12345678901234567890, "a": null, "b": [1, null]}',
				"json",
				"toml",
			),
		).toEqual({
			text: 'id = "12345678901234567890"\nb = [1]\n',
			changes: [
				"TOML has no null, so these are left out: a, b",
				"Whole numbers too long for TOML become text: id",
			].sort(
				(a, b) =>
					(a.includes("null") ? -1 : 1) -
					(b.includes("null") ? -1 : 1),
			),
		});
	});

	test("TOML dates, comments and special numbers", async () => {
		expect(
			await run(
				"a = 2026-12-22 # note\nb = 07:30:00\nc = inf\nd = 1.0",
				"toml",
				"json",
			),
		).toEqual({
			text: '{\n  "a": "2026-12-22",\n  "b": "07:30:00",\n  "c": null,\n  "d": 1.0\n}',
			changes: [
				"Comments are left out",
				"JSON has no dates, so these become text: a, b",
				"JSON has no infinity or NaN, so these become null: c",
			],
		});
	});

	test("YAML comments, documents and references", async () => {
		expect(
			await run("a: '# no'\nb: |\n  # no\nc: x#no\n", "yaml", "json"),
		).toMatchObject({ changes: [] });
		expect(await run("a: 1 # yes\n---\nb: 0x1F\n", "yaml", "json")).toEqual(
			{
				text: '[\n  {\n    "a": 1\n  },\n  {\n    "b": 31\n  }\n]',
				changes: [
					"The separate documents become one list",
					"Comments are left out",
				],
			},
		);
		const merged = await run(
			"base: &b {x: 1, y: [2]}\nitem:\n  <<: *b\n  x: 3\nsame: *b\n",
			"yaml",
			"json",
		);
		expect(JSON.parse(merged.text)).toEqual({
			base: { x: 1, y: [2] },
			item: { x: 3, y: [2] },
			same: { x: 1, y: [2] },
		});
		expect(merged.changes).toEqual([
			"References (& and *) are written out in full",
		]);
	});

	test("repeated names in JSON", async () => {
		expect((await run('{"a":1,"a":2}', "json", "yaml")).changes).toEqual([
			"Only the last value of a repeated name is kept: a",
		]);
	});

	test("CSV cells become the values they clearly are", async () => {
		const { text, changes } = await run(
			"id,zip,ok,n,long,note,note\n1,00100,TRUE,1.5,12345678901234567890,,x\n2,33100,false,,1,y,z\n",
			"csv",
			"json",
		);
		expect(JSON.parse(text)).toEqual([
			{
				id: 1,
				zip: "00100",
				ok: true,
				n: 1.5,
				long: "12345678901234567890",
				note: "",
				"note 2": "x",
			},
			{
				id: 2,
				zip: "33100",
				ok: false,
				n: null,
				long: "1",
				note: "y",
				"note 2": "z",
			},
		]);
		expect(changes).toEqual([
			"Columns with the same name get a number added: note 2",
			"Blank cells become null in columns of numbers or true and false: n",
		]);
	});

	test("uneven CSV rows", async () => {
		const { text, changes } = await run("a,b\n1\n1,2,3", "csv", "json");
		expect(JSON.parse(text)).toEqual([
			{ a: 1 },
			{ a: 1, b: 2, "Column 3": 3 },
		]);
		expect(changes).toHaveLength(2);
	});
});

describe("rare losses are reported too", () => {
	test("TOML decimals and times that are too precise", async () => {
		const precise =
			"a = 3.14159265358979323846\nb = 2026-01-01T07:30:00.123456Z";
		expect((await run(precise, "toml", "yaml")).changes).toEqual([
			"Times are cut to milliseconds",
			"Decimals with very many digits are rounded",
		]);
		const fine =
			"a = 0.1234567890\nb = 07:30:00.120000\nc = 3.141592653589793\nd = 123456789.0\ne = '1.23456789012345678901234'";
		expect((await run(fine, "toml", "yaml")).changes).toEqual([]);
	});

	test("broken characters", async () => {
		const result = await run('{"a":"x\\ud800"}', "json", "toml");
		expect(result.text).toBe('a = "x\uFFFD"\n');
		expect(result.changes).toHaveLength(1);
	});

	test("columns that end up with the same name", async () => {
		const result = await run('[{"a":{"b":1},"a.b":2}]', "json", "csv");
		expect(result.text).toBe("a.b,a.b 2\n1,2");
		expect(result.changes).toContain(
			"Columns with the same name get a number added: a.b 2",
		);
	});
});

describe("what can't be converted", () => {
	test("explains why", async () => {
		expect(await reason("[1]", "json", "toml")).toContain("top level");
		expect(await reason("[1]", "json", "csv")).toContain("every item");
		expect(await reason("&a [*a]", "yaml", "json")).toContain("itself");
		expect(await reason("? [1]\n: 2", "yaml", "json")).toContain(
			"as a name",
		);
	});

	test("stops at data that would explode or overflow", async () => {
		const lines = ["a0: &a0 [x, x]"];
		for (let i = 1; i < 40; i++)
			lines.push(`a${i}: &a${i} [*a${i - 1}, *a${i - 1}]`);
		expect(await reason(lines.join("\n"), "yaml", "json")).toContain(
			"too large",
		);
		const deep = "[".repeat(200_000) + "]".repeat(200_000);
		expect(await reason(deep, "json", "yaml")).toContain("too deeply");
	});
});

describe("round trips", () => {
	// A fixed seed keeps failures repeatable.
	let seed = 7;
	const random = (max: number) => {
		seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
		return Math.floor((seed / 2_147_483_648) * max);
	};
	const pieces = [
		..."aZ0 -:#'\"\\/\n\t,.[]{}&*!|>%@`?=~_<",
		"ä",
		"漢",
		"😀",
		": ",
		" #",
		"true",
		"no",
		"1e5",
		"0x1",
		"---",
		"\u007f",
		"\u0085",
		"\u2028",
		"\ufeff",
		"\u0001",
		"\r",
		"\n\n",
		'"""',
		"<<",
	];
	const text = () => {
		let result = "";
		for (let n = random(6); n > 0; n--)
			result += pieces[random(pieces.length)];
		return result;
	};
	const numbers = [
		"0",
		"-0",
		"1.10",
		"-12",
		"1e5",
		"1E+3",
		"0.000001",
		"9223372036854775807",
	];
	const value = (depth: number, withNull: boolean): string => {
		const kind = random(depth > 0 ? 8 : 5);
		if (kind < 2) return JSON.stringify(text());
		if (kind === 2) return numbers[random(numbers.length)] ?? "0";
		if (kind === 3) return random(2) ? "true" : "false";
		if (kind === 4) return withNull ? "null" : '""';
		if (kind < 6)
			return `[${Array.from({ length: random(4) }, () => value(depth - 1, withNull)).join()}]`;
		return object(depth, withNull);
	};
	const object = (depth: number, withNull: boolean) => {
		const names = new Set(Array.from({ length: random(5) }, text));
		names.delete("<<");
		return `{${[...names].map((name) => `${JSON.stringify(name)}:${value(depth - 1, withNull)}`).join()}}`;
	};
	const same = (a: Data, b: Data, source: string, written: string) => {
		if (!Bun.deepEquals(a, b, true))
			throw new Error(`Changed:\n${source}\n${written}`);
	};

	test("JSON to YAML and back", () => {
		for (let i = 0; i < 5000; i++) {
			const source = value(4, true);
			const data = readJsonData(source, new Changes());
			const yaml = writeYaml(data, new Changes());
			same(readYamlData(yaml, new Changes()), data, source, yaml);
			const json = writeJson(data, new Changes());
			same(readJsonData(json, new Changes()), data, source, json);
		}
	});

	test("YAML text stays text for older readers too", () => {
		for (let i = 0; i < 5000; i++) {
			const original = text();
			const yaml = writeYaml([original], new Changes());
			expect(load(yaml, { schema: YAML11_SCHEMA })).toEqual([original]);
		}
	});

	test("JSON to TOML and back", () => {
		const comparable = (data: Data): unknown =>
			data instanceof Map
				? Object.fromEntries(
						[...data].map(([name, child]) => [
							name,
							comparable(child),
						]),
					)
				: Array.isArray(data)
					? data.map(comparable)
					: data !== null && typeof data === "object"
						? // TOML has no negative zero for whole numbers.
							Number(data.text) + 0
						: data;
		for (let i = 0; i < 5000; i++) {
			const source = object(4, false);
			const data = readJsonData(source, new Changes());
			const toml = writeToml(data, new Changes());
			const back = readTomlData(toml, new Changes());
			if (!Bun.deepEquals(comparable(back), comparable(data), true))
				throw new Error(`Changed:\n${source}\n${toml}`);
		}
	});

	test("JSON to CSV and back, for flat text", async () => {
		for (let i = 0; i < 1000; i++) {
			const rows = Array.from({ length: 3 }, () => ({
				first: `t${text()}`,
				second: `t${text()}`,
			}));
			const { text: csv } = await run(
				JSON.stringify(rows),
				"json",
				"csv",
			);
			const back = readCsvData(csv, new Changes()) as Map<string, Data>[];
			expect(back.map((row) => Object.fromEntries(row))).toEqual(rows);
		}
	});
});
