import { type Changes, type Data, DateText, NumberText } from "./data";

/** Reads JSON that is known to be valid. */
export function readJsonData(source: string, changes: Changes): Data {
	let i = 0;

	const skipSpace = () => {
		while (" \t\n\r".includes(source.charAt(i)) && i < source.length) i++;
	};
	const readText = (): string => {
		const start = i++;
		let hasEscapes = false;
		for (; source.charAt(i) !== '"'; i++) {
			if (source.charAt(i) === "\\") {
				hasEscapes = true;
				i++;
			}
		}
		i++;
		return hasEscapes
			? (JSON.parse(source.slice(start, i)) as string)
			: source.slice(start + 1, i - 1);
	};
	const readValue = (): Data => {
		skipSpace();
		const char = source.charAt(i);
		if (char === '"') return readText();
		if (char === "{") {
			const map = new Map<string, Data>();
			i++;
			for (skipSpace(); source.charAt(i) !== "}"; skipSpace()) {
				if (source.charAt(i) === ",") {
					i++;
					skipSpace();
				}
				const name = readText();
				skipSpace();
				i++;
				if (map.has(name))
					changes.add(
						"Only the last value of a repeated name is kept",
						name,
					);
				map.set(name, readValue());
			}
			i++;
			return map;
		}
		if (char === "[") {
			const list: Data[] = [];
			i++;
			for (skipSpace(); source.charAt(i) !== "]"; skipSpace()) {
				if (source.charAt(i) === ",") i++;
				list.push(readValue());
			}
			i++;
			return list;
		}
		const start = i;
		while (i < source.length && !" \t\n\r,]}".includes(source.charAt(i)))
			i++;
		const word = source.slice(start, i);
		if (word === "null") return null;
		if (word === "true" || word === "false") return word === "true";
		return new NumberText(word);
	};
	return readValue();
}

export function writeJson(data: Data, changes: Changes): string {
	const out: string[] = [];
	const write = (value: Data, pad: string, name: string) => {
		const inner = `${pad}  `;
		if (value instanceof Map) {
			if (value.size === 0) return out.push("{}");
			let separator = "{\n";
			for (const [key, child] of value) {
				out.push(separator, inner, JSON.stringify(key), ": ");
				write(child, inner, key);
				separator = ",\n";
			}
			return out.push("\n", pad, "}");
		}
		if (Array.isArray(value)) {
			if (value.length === 0) return out.push("[]");
			let separator = "[\n";
			for (const child of value) {
				out.push(separator, inner);
				write(child, inner, name);
				separator = ",\n";
			}
			return out.push("\n", pad, "]");
		}
		if (value instanceof NumberText) {
			if (!value.isSpecial) return out.push(value.text);
			changes.add(
				"JSON has no infinity or NaN, so these become null",
				name,
			);
			return out.push("null");
		}
		if (value instanceof DateText) {
			changes.add("JSON has no dates, so these become text", name);
			return out.push(JSON.stringify(value.text));
		}
		return out.push(JSON.stringify(value));
	};
	write(data, "", "");
	return out.join("");
}
