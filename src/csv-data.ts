import { guessDelimiter, hasHeader, readRows } from "./csv";
import {
	type Changes,
	ConversionError,
	type Data,
	type DataMap,
	DateText,
	makeUnique,
	NumberText,
} from "./data";
import { writeJson } from "./json-data";

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
/** Longer runs of digits are IDs, which many programs would round as numbers. */
const isNumber = (cell: string) => NUMBER.test(cell) && !/^-?\d{16}/.test(cell);
const isBoolean = (cell: string) => /^(?:true|false)$/i.test(cell);

const REPEATED = "Columns with the same name get a number added";

export function readCsvData(source: string, changes: Changes): Data {
	const rows: string[][] = [];
	for (const { cells } of readRows(source, guessDelimiter(source)))
		rows.push(cells);
	const [first = []] = rows;
	const header = hasHeader(first);
	if (header) rows.shift();

	const width = rows.reduce(
		(widest, row) => Math.max(widest, row.length),
		first.length,
	);
	const names: string[] = [];
	const taken = new Set<string>();
	for (let i = 0; i < width; i++) {
		const given = header ? first[i]?.trim() : undefined;
		const name = makeUnique(given ?? `Column ${i + 1}`, taken);
		if (given !== undefined && name !== given) changes.add(REPEATED, name);
		taken.add(name);
		names.push(name);
	}
	if (rows.some((row) => row.length < first.length))
		changes.add(
			"Some rows are too short, so their last names are left out",
		);
	if (width > first.length)
		changes.add(
			"Some rows are too long, so their extra cells get new names",
			names[first.length],
		);

	// A column only holds numbers if every cell does. Anything else stays text.
	const kinds = names.map((name, i) => {
		const filled = rows
			.map((row) => row[i] ?? "")
			.filter((cell) => cell !== "");
		if (filled.length === 0) return "text";
		const kind = filled.every(isNumber)
			? "number"
			: filled.every(isBoolean)
				? "boolean"
				: "text";
		if (kind !== "text" && rows.some((row) => row[i] === ""))
			changes.add(
				"Blank cells become null in columns of numbers or true and false",
				name,
			);
		return kind;
	});
	return rows.map((row) => {
		const item: DataMap = new Map();
		for (const [i, cell] of row.entries()) {
			const name = names[i] ?? "";
			if (kinds[i] === "text") item.set(name, cell);
			else if (cell === "") item.set(name, null);
			else if (kinds[i] === "number")
				item.set(name, new NumberText(cell));
			else item.set(name, cell.toLowerCase() === "true");
		}
		return item;
	});
}

const MAX_COLUMNS = 2000;

export function writeCsv(data: Data, changes: Changes): string {
	if (!Array.isArray(data) || data.length === 0)
		throw new ConversionError("CSV needs a list of similar items.");

	// Columns are found by their whole path, so that a name containing a dot
	// can't be mistaken for a nested one.
	const columns = new Map<string, number>();
	const headings: string[] = [];
	const taken = new Set<string>();
	const rows: string[][] = [];

	const addCell = (row: string[], path: string[], value: Data) => {
		const id = JSON.stringify(path);
		let index = columns.get(id);
		if (index === undefined) {
			index = columns.size;
			if (index === MAX_COLUMNS)
				throw new ConversionError(
					"These items have too little in common to share a table.",
				);
			columns.set(id, index);
			const heading = makeUnique(path.join("."), taken);
			if (heading !== path.join(".")) changes.add(REPEATED, heading);
			taken.add(heading);
			headings.push(heading);
		}
		row[index] = quote(writeCell(value, headings[index] ?? "", changes));
	};
	const addItem = (row: string[], path: string[], item: DataMap) => {
		for (const [name, value] of item) {
			const inner = [...path, name];
			if (value instanceof Map && value.size > 0) {
				changes.add(
					"Nested objects are spread over columns of their own",
					inner.join("."),
				);
				addItem(row, inner, value);
			} else addCell(row, inner, value);
		}
	};
	for (const item of data) {
		if (!(item instanceof Map))
			throw new ConversionError("CSV needs every item to be an object.");
		const row: string[] = [];
		addItem(row, [], item);
		rows.push(row);
	}
	if (headings.length === 0)
		throw new ConversionError("These items are all empty.");

	const lines = [headings.map(quote).join(",")];
	for (const row of rows) {
		const cells: string[] = [];
		for (let i = 0; i < headings.length; i++) {
			const cell = row[i];
			if (cell === undefined)
				changes.add("Missing values become blank cells", headings[i]);
			cells.push(cell ?? "");
		}
		// A completely blank line would not count as a row.
		lines.push(
			cells.length === 1 && cells[0] === "" ? '""' : cells.join(","),
		);
	}
	return lines.join("\n");
}

function writeCell(value: Data, name: string, changes: Changes): string {
	if (value === null) {
		changes.add("CSV has no null, so it becomes a blank cell", name);
		return "";
	}
	if (value instanceof NumberText || value instanceof DateText)
		return value.text;
	if (typeof value === "boolean") return String(value);
	if (typeof value === "string") {
		if (isNumber(value) || isBoolean(value))
			changes.add(
				"Text that looks like a number, true or false can't be told apart from the real thing",
				name,
			);
		return value;
	}
	changes.add("Lists are written as JSON inside a cell", name);
	return writeJson(value, changes).replace(/\n\s*/g, "");
}

function quote(cell: string): string {
	return /[",\r\n]|^\s|\s$/.test(cell)
		? `"${cell.replaceAll('"', '""')}"`
		: cell;
}
