import { count, formatNumber, formatSize } from "./format";
import type {
	Convertible,
	DataType,
	Explanation,
	Fact,
	Format,
	Language,
	Section,
} from "./types";

/** Building blocks shared by the explanations of every type. */

export interface Mistake {
	offset: number;
	/** What is wrong, without a full stop. */
	title: string;
	/** Why, and how to fix it. */
	help: string;
	/** Shown beside the line itself. */
	hint: string;
}

/** An explanation, with the data itself for anyone who wants a closer look. */
export interface Read {
	explanation: Explanation;
	value?: unknown;
}

const MAX_NAMES = 50;
/** How many characters of a value to show, and how many names or items. */
const MAX_PREVIEW = 100;
const MAX_PREVIEWED = 4;

export const byteLength = (text: string) =>
	new TextEncoder().encode(text).length;

export function countLines(text: string, end = text.length): number {
	let lines = 1;
	for (
		let i = text.indexOf("\n");
		i >= 0 && i < end;
		i = text.indexOf("\n", i + 1)
	)
		lines++;
	return lines;
}

export const basics = (text: string): Fact[] => [
	{ label: "Size", value: formatSize(byteLength(text)) },
	{ label: "Lines", value: formatNumber(countLines(text)) },
];

export const glance = (facts: Fact[]): Section => ({
	kind: "facts",
	title: "At a glance",
	facts,
});

/** The data was recognised, but something in it is wrong. */
export function explainMistake(
	type: DataType,
	language: Language,
	text: string,
	{ offset, title, help, hint }: Mistake,
): Explanation {
	const line = countLines(text, offset);
	const column = offset - text.lastIndexOf("\n", offset - 1);
	const place =
		column > 200
			? `line ${formatNumber(line)}, character ${formatNumber(column)}`
			: `line ${formatNumber(line)}`;
	return {
		type,
		summary: `${place.replace(/^l/, "L")} has a mistake, so it can't be read.`,
		sections: [
			{
				kind: "problem",
				title: "The problem",
				strong: `${title} on ${place}.`,
				text: help,
				excerpt: excerpt(text, offset),
			},
			glance(basics(text)),
		],
		outputs: [
			{
				title: "As pasted",
				text,
				language,
				error: { line, message: hint },
			},
		],
	};
}

function excerpt(
	text: string,
	offset: number,
): [before: string, at: string, after: string] {
	const tidy = (part: string) => part.replace(/\s+/g, " ");
	return [
		tidy(text.slice(Math.max(0, offset - 24), offset)),
		tidy(text.charAt(offset)),
		tidy(text.slice(offset + 1, offset + 25)),
	];
}

// Data made of objects and lists: JSON, YAML and TOML

export const isObject = (value: unknown): value is Record<string, unknown> =>
	value !== null &&
	typeof value === "object" &&
	!Array.isArray(value) &&
	!(value instanceof Date);

function describe(value: unknown): string {
	if (value === null || value === undefined) return "null";
	if (Array.isArray(value)) return `list of ${formatNumber(value.length)}`;
	if (value instanceof Date) return "date or time";
	switch (typeof value) {
		case "object":
			return `object, ${count(Object.keys(value).length, "property", "properties")}`;
		case "string":
			return "text";
		case "boolean":
			return "true or false";
		default:
			return "number";
	}
}

/** A short look at the value itself, if it can be shown exactly. */
function preview(value: unknown): string | undefined {
	if (Array.isArray(value)) {
		const [first] = value;
		return isObject(first)
			? listNames(Object.keys(first))
			: listNames(value.slice(0, MAX_PREVIEWED + 1).map(previewItem));
	}
	if (isObject(value)) return listNames(Object.keys(value));
	return previewItem(value);
}

function previewItem(value: unknown): string | undefined {
	switch (typeof value) {
		case "string": {
			const start = value.slice(0, MAX_PREVIEW).trim();
			return value.length > MAX_PREVIEW ? `${start} …` : start;
		}
		case "boolean":
		case "bigint":
			return `${value}`;
		case "number": {
			// Longer ones may have been rounded when they were read.
			const text = `${value}`;
			return text.length <= 15 ? text : undefined;
		}
		default:
			return undefined;
	}
}

/** Leaves the list out if any of it can't be shown. */
function listNames(names: (string | undefined)[]): string | undefined {
	if (!names.every(Boolean)) return undefined;
	const shown = names.slice(0, MAX_PREVIEWED).join(", ");
	return names.length > MAX_PREVIEWED ? `${shown} …` : shown;
}

function describeWithValue(value: unknown): Pick<Fact, "value" | "note"> {
	const kind = describe(value);
	const shown = preview(value);
	return shown ? { value: shown, note: kind } : { value: kind };
}

function limitNames(facts: Fact[], total: number): Fact[] {
	return total > MAX_NAMES
		? [
				...facts,
				{ label: "And more", value: formatNumber(total - MAX_NAMES) },
			]
		: facts;
}

/** Counts each object once, however many times YAML refers back to it. */
export function measure(root: unknown): { properties: number; depth: number } {
	const seen = new Set<unknown>();
	const waiting: [value: unknown, depth: number][] = [[root, 1]];
	let properties = 0;
	let deepest = 0;
	for (let next = waiting.pop(); next; next = waiting.pop()) {
		const [value, depth] = next;
		const isList = Array.isArray(value);
		if ((!isList && !isObject(value)) || seen.has(value)) continue;
		seen.add(value);
		deepest = Math.max(deepest, depth);
		const children: unknown[] = isList ? value : Object.values(value);
		if (!isList) properties += children.length;
		for (const child of children) waiting.push([child, depth + 1]);
	}
	return { properties, depth: deepest };
}

/** Lists what is at the top level, or what the items of a list have in common. */
export function describeInside(
	value: unknown,
	itemsTitle = "Each item has",
): Section[] {
	if (isObject(value)) {
		const entries = Object.entries(value);
		if (entries.length === 0) return [];
		const facts = entries.slice(0, MAX_NAMES).map(([name, child]) => ({
			label: name,
			...describeWithValue(child),
			isName: true,
		}));
		return [
			{
				kind: "facts",
				title: "What's inside",
				facts: limitNames(facts, entries.length),
			},
		];
	}
	if (!Array.isArray(value) || value.length === 0) return [];

	const names = new Map<string, { kinds: Set<string>; seen: number }>();
	for (const item of value) {
		if (!isObject(item)) return [describeItems(value)];
		for (const [name, child] of Object.entries(item)) {
			let entry = names.get(name);
			if (!entry)
				names.set(name, (entry = { kinds: new Set(), seen: 0 }));
			entry.seen++;
			entry.kinds.add(
				Array.isArray(child)
					? "list"
					: isObject(child)
						? "object"
						: describe(child),
			);
		}
	}
	if (names.size === 0) return [];
	const facts = [...names]
		.slice(0, MAX_NAMES)
		.map(([name, { kinds, seen }]) => {
			// "text or null" reads better than "null or text".
			const sorted = [...kinds].filter((kind) => kind !== "null");
			if (kinds.has("null")) sorted.push("null");
			const missing =
				seen < value.length
					? `, missing in ${formatNumber(value.length - seen)}`
					: "";
			return {
				label: name,
				value: sorted.join(" or ") + missing,
				isName: true,
			};
		});
	return [
		{
			kind: "facts",
			title: itemsTitle,
			facts: limitNames(facts, names.size),
		},
	];
}

function describeItems(items: unknown[]): Section {
	const names: Record<string, string> = {
		null: "Null",
		text: "Text",
		number: "Numbers",
		"date or time": "Dates or times",
	};
	const kinds = new Map<string, number>();
	for (const item of items) {
		const kind = Array.isArray(item)
			? "Lists"
			: isObject(item)
				? "Objects"
				: (names[describe(item)] ?? "True or false");
		kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
	}
	return {
		kind: "facts",
		title: "Items",
		facts: [...kinds].map(([label, total]) => ({
			label,
			value: formatNumber(total),
		})),
	};
}

export function summarise(value: unknown, properties: number): string {
	if (Array.isArray(value)) {
		if (value.length === 0) return "An empty list.";
		return value.every(isObject)
			? `A list of ${count(value.length, "object")}.`
			: `A list of ${count(value.length, "item")}.`;
	}
	if (!isObject(value)) return `A single value: ${describe(value)}.`;
	const top = Object.keys(value).length;
	if (top === 0) return "An empty object.";
	const atTop = count(top, "property", "properties");
	return properties > top
		? `An object with ${atTop} at the top and ${formatNumber(properties)} in total.`
		: `An object with ${atTop}.`;
}

export const shapeFacts = (properties: number, depth: number): Fact[] => [
	{ label: "Properties", value: formatNumber(properties) },
	{ label: "Deepest nesting", value: count(depth, "level") },
];

export const NO_TOP_LIST = "TOML can't hold a list at the top level.";

/** Which formats the data can't be converted to, and why. */
export function describeConversion(from: Format, value: unknown): Convertible {
	const unavailable: Convertible["unavailable"] = {};
	if (Array.isArray(value)) unavailable.toml = NO_TOP_LIST;
	else if (!isObject(value))
		unavailable.toml = "TOML needs a name for every value.";

	if (!Array.isArray(value))
		unavailable.csv = `CSV needs a list of similar items, and this is a single ${isObject(value) ? "object" : "value"}.`;
	else if (value.length === 0)
		unavailable.csv =
			"CSV needs a list of similar items, and this one is empty.";
	else if (!value.every(isObject))
		unavailable.csv =
			"CSV needs a list of objects, and some of these items are something else.";
	return { from, unavailable };
}
