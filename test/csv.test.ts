import { expect, test } from "bun:test";
import { guessDelimiter, readRows } from "../src/csv";

const read = (text: string, delimiter = ",") =>
	[...readRows(text, delimiter)].map(({ cells }) => cells);

test("reads quoted, blank and multi-line cells", () => {
	expect(read('a,"b ""q"", c",\r\n\n"x\ny",,z')).toEqual([
		["a", 'b "q", c', ""],
		["x\ny", "", "z"],
	]);
});

test("leaves quotes in the middle of a cell alone", () => {
	expect(read('5" pipe,ok')).toEqual([['5" pipe', "ok"]]);
});

test("knows where each row starts", () => {
	const text = 'a,b\r\n"1\n2",3\n4,5';
	expect(
		[...readRows(text, ",")].map(({ start, end }) =>
			text.slice(start, end),
		),
	).toEqual(["a,b", '"1\n2",3', "4,5"]);
});

test.each([
	["a,b\n1,2", ","],
	["a;b\n1,5;2,5", ";"],
	["a\tb\n1, 2\t3", "\t"],
	["a|b|c\n1|2|3", "|"],
	["word", ","],
])("finds the delimiter in %j", (text, delimiter) => {
	expect(guessDelimiter(text)).toBe(delimiter);
});
