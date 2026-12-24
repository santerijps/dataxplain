import {
	byteLength,
	countLines,
	explainMistake,
	glance,
	NO_TOP_LIST,
} from "./describe";
import { count, formatNumber, formatSize } from "./format";
import type { Column, Explanation, Section, Table } from "./types";

export const DELIMITERS: Record<string, string> = {
	"\t": "tabs",
	",": "commas",
	";": "semicolons",
	"|": "vertical bars",
};

export interface CsvRow {
	/** Where the row is in the text, without its line break. */
	start: number;
	end: number;
	cells: string[];
}

/** Reads rows one at a time. Stops with `false` at a quote that is never closed. */
export function* readRows(
	text: string,
	delimiter: string,
): Generator<CsvRow, true | { unclosed: number }> {
	let i = 0;
	while (i < text.length) {
		const start = i;
		const cells: string[] = [];
		while (true) {
			if (text.charAt(i) === '"') {
				const opened = i++;
				let cell = "";
				while (true) {
					const quote = text.indexOf('"', i);
					if (quote < 0) return { unclosed: opened };
					cell += text.slice(i, quote);
					i = quote + 1;
					if (text.charAt(i) !== '"') break;
					cell += '"';
					i++;
				}
				// Lenient: text after a closing quote still belongs to the cell.
				const rest = i;
				i = findCellEnd(text, i, delimiter);
				cells.push(cell + text.slice(rest, i));
			} else {
				const cellStart = i;
				i = findCellEnd(text, i, delimiter);
				cells.push(text.slice(cellStart, i));
			}
			if (text.charAt(i) !== delimiter) break;
			i++;
		}
		const end = i;
		if (text.charAt(i) === "\r") i++;
		if (text.charAt(i) === "\n") i++;
		// Blank lines aren't rows.
		if (end > start) yield { start, end, cells };
	}
	return true;
}

function findCellEnd(text: string, from: number, delimiter: string): number {
	for (let i = from; i < text.length; i++) {
		const char = text.charAt(i);
		if (
			char === delimiter ||
			char === "\n" ||
			(char === "\r" && text.charAt(i + 1) === "\n")
		)
			return i;
	}
	return text.length;
}

/** The delimiter that splits the first rows most evenly. */
export function guessDelimiter(text: string): string {
	let best = ",";
	let bestScore = 0;
	for (const delimiter of Object.keys(DELIMITERS)) {
		const widths: number[] = [];
		for (const { cells } of readRows(text, delimiter)) {
			widths.push(cells.length);
			if (widths.length === 20) break;
		}
		const [first = 1] = widths;
		if (first < 2) continue;
		const even = widths.filter((width) => width === first).length;
		const score = even / widths.length + first / 1000;
		if (score > bestScore) {
			best = delimiter;
			bestScore = score;
		}
	}
	return best;
}

const KINDS: [name: string, pattern: RegExp][] = [
	["true or false", /^(?:true|false|yes|no)$/i],
	// Numbers with a leading zero are codes, such as postcodes.
	["whole number", /^[+-]?(?:0|[1-9]\d*)$/],
	["number", /^[+-]?(?:(?:0|[1-9]\d*)(?:[.,]\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/],
	["date", /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}([./])\d{1,2}\1\d{4})$/],
	[
		"date and time",
		/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/,
	],
];
const isData = (cell: string) => KINDS.some(([, kind]) => kind.test(cell));

/** Column names are all present, and don't look like data themselves. */
export function hasHeader(first: string[]): boolean {
	return first.every((cell) => cell.trim() !== "" && !isData(cell.trim()));
}

interface ColumnScan extends Column {
	kinds: typeof KINDS;
	filled: number;
	blank: number;
}

const MAX_COLUMNS_LISTED = 100;
const MAX_ROWS_LISTED = 5;

export function explainCsv(text: string): Explanation {
	const delimiter = guessDelimiter(text);
	const starts: number[] = [];
	const uneven: { row: number; line: number; cells: number }[] = [];
	let unevenRows = 0;
	let columns: ColumnScan[] = [];
	let header = false;

	const rows = readRows(text, delimiter);
	let next = rows.next();
	for (; !next.done; next = rows.next()) {
		const { start, cells } = next.value;
		if (columns.length === 0) {
			header = hasHeader(cells);
			columns = cells.map((cell, i) => ({
				name: header ? cell.trim() : `Column ${i + 1}`,
				width: header ? cell.trim().length : 8,
				kinds: KINDS,
				filled: 0,
				blank: 0,
			}));
			if (header) continue;
		}
		starts.push(start);
		if (cells.length !== columns.length) {
			unevenRows++;
			if (uneven.length < MAX_ROWS_LISTED)
				uneven.push({
					row: starts.length,
					line: countLines(text, start),
					cells: cells.length,
				});
		}
		for (let i = 0; i < columns.length; i++) {
			const column = columns[i];
			if (!column) continue;
			const cell = cells[i]?.trim() ?? "";
			if (cell === "") {
				column.blank++;
				continue;
			}
			column.filled++;
			if (cell.length > column.width) column.width = cell.length;
			if (column.kinds.length > 0)
				column.kinds = column.kinds.filter(([, kind]) =>
					kind.test(cell),
				);
		}
	}
	if (next.value !== true)
		return explainMistake("csv", "text", text, {
			offset: next.value.unclosed,
			title: "Missing closing quote",
			help: "A cell that starts with a quote must end with one. To write a quote inside it, double it.",
			hint: "The quote on this line is never closed",
		});

	const sections: Section[] = [];
	if (unevenRows > 0) {
		const list = uneven
			.map(({ line, cells }) => `line ${formatNumber(line)} has ${cells}`)
			.join(", ");
		const more = unevenRows - uneven.length;
		sections.push({
			kind: "problem",
			title: "Worth checking",
			strong: `${count(unevenRows, "row has", "rows have")} a different number of cells.`,
			text: `Most should have ${columns.length}, but ${list}${more > 0 ? `, and ${formatNumber(more)} more` : ""}.`,
		});
	}
	sections.push(
		{
			kind: "columns",
			title: "Columns",
			columns: columns
				.slice(0, MAX_COLUMNS_LISTED)
				.map(({ name, kinds, filled, blank }) => ({
					name,
					type: filled === 0 ? "empty" : (kinds[0]?.[0] ?? "text"),
					blank: formatNumber(blank),
				})),
			more: Math.max(0, columns.length - MAX_COLUMNS_LISTED),
		},
		glance([
			{ label: "Size", value: formatSize(byteLength(text)) },
			{ label: "Rows", value: formatNumber(starts.length) },
			{ label: "Columns", value: formatNumber(columns.length) },
			{ label: "Header row", value: header ? "Yes" : "No" },
		]),
	);

	const table: Table = {
		columns: columns.map(({ name, width }) => ({ name, width })),
		delimiter,
		rowStarts: new Uint32Array(starts),
	};
	const size = `${count(starts.length, "row")} and ${count(columns.length, "column")}`;
	return {
		type: "csv",
		summary:
			columns.length > 1
				? `${size}, separated by ${DELIMITERS[delimiter]}.`
				: `${size}.`,
		sections,
		conversion: {
			from: "csv",
			unavailable: { toml: NO_TOP_LIST },
		},
		outputs: [{ title: "Table", text, language: "text", table }],
	};
}
