/**
 * What every convertible format is read into, and written from. JavaScript's own
 * values won't do: they round long numbers and move names that look like numbers.
 */

/** A number exactly as it was written, in JSON's notation, or one of three special values. */
export class NumberText {
	constructor(readonly text: string) {}

	get isSpecial(): boolean {
		return /[IN]/.test(this.text);
	}
}

/** A date or time, in ISO 8601 notation. */
export class DateText {
	constructor(readonly text: string) {}
}

export type Data =
	null | boolean | string | NumberText | DateText | Data[] | DataMap;

export type DataMap = Map<string, Data>;

/** Something that isn't the same after converting. */
export interface Change {
	text: string;
	/** The names it applies to, if that helps. */
	names: string[];
	/** How many names were left out of the list. */
	more: number;
}

const MAX_NAMES = 5;

/** Collects changes, listing the same kind of change only once. */
export class Changes {
	private readonly found = new Map<string, Set<string>>();

	add(text: string, name = "") {
		let names = this.found.get(text);
		if (!names) this.found.set(text, (names = new Set()));
		if (name !== "") names.add(name);
	}

	list(): Change[] {
		return [...this.found].map(([text, names]) => ({
			text,
			names: [...names].slice(0, MAX_NAMES),
			more: Math.max(0, names.size - MAX_NAMES),
		}));
	}
}

/** The data can't be converted. The message says why, in plain words. */
export class ConversionError extends Error {}

/** Keeps a second column or name from replacing the first. */
export function makeUnique(
	name: string,
	taken: { has(name: string): boolean },
) {
	let unique = name;
	for (let i = 2; taken.has(unique); i++) unique = `${name} ${i}`;
	return unique;
}
