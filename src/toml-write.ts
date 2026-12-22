import {
	type Changes,
	ConversionError,
	type Data,
	type DataMap,
	DateText,
	NumberText,
} from "./data";

const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 63n - 1n;

const escapeText = (text: string) =>
	JSON.stringify(text).replaceAll("\u007f", "\\u007f");

/** Several lines read best between triple quotes, when nothing needs escaping. */
const isBlock = (text: string) =>
	text.includes("\n") && !/[\\\r]|"""|"$|[^\P{C}\n\t]/u.test(text);

const isTableList = (value: Data): value is DataMap[] =>
	Array.isArray(value) &&
	value.length > 0 &&
	value.every((item) => item instanceof Map);

export function writeToml(data: Data, changes: Changes): string {
	if (!(data instanceof Map))
		throw new ConversionError(
			Array.isArray(data)
				? "TOML can't hold a list at the top level."
				: "TOML needs a name for every value.",
		);

	const writeText = (text: string) => {
		if (text.isWellFormed()) return escapeText(text);
		changes.add("Broken characters are replaced with \uFFFD");
		return escapeText(text.toWellFormed());
	};
	const writeName = (name: string) =>
		/^[\w-]+$/.test(name) ? name : writeText(name);
	const isNull = (value: Data, name: string) => {
		if (value === null)
			changes.add("TOML has no null, so these are left out", name);
		return value === null;
	};
	const writeValue = (value: Data, name: string): string => {
		if (value instanceof Map) {
			const pairs = [...value]
				.filter(([key, child]) => !isNull(child, key))
				.map(
					([key, child]) =>
						`${writeName(key)} = ${writeValue(child, key)}`,
				);
			return pairs.length > 0 ? `{ ${pairs.join(", ")} }` : "{}";
		}
		if (Array.isArray(value))
			return `[${value
				.filter((child) => !isNull(child, name))
				.map((child) => writeValue(child, name))
				.join(", ")}]`;
		if (value instanceof DateText) return value.text;
		if (value instanceof NumberText) {
			if (value.isSpecial)
				return value.text
					.replace("Infinity", "inf")
					.replace("NaN", "nan");
			if (/^-?\d+$/.test(value.text)) {
				const integer = BigInt(value.text);
				if (integer < MIN_INTEGER || integer > MAX_INTEGER) {
					changes.add(
						"Whole numbers too long for TOML become text",
						name,
					);
					return writeText(value.text);
				}
			}
			return value.text;
		}
		if (typeof value !== "string") return String(value);
		return isBlock(value) ? `"""\n${value}"""` : writeText(value);
	};

	const lines: string[] = [];
	const writeHeader = (header: string) => {
		if (lines.length > 0) lines.push("");
		lines.push(header);
	};
	const writeTable = (table: DataMap, path: string[], header?: string) => {
		const plain: [string, Data][] = [];
		const nested: [string, DataMap | DataMap[]][] = [];
		for (const [name, value] of table) {
			if (isNull(value, name)) continue;
			if (value instanceof Map || isTableList(value))
				nested.push([name, value]);
			else plain.push([name, value]);
		}
		// A table that only holds other tables doesn't need a header of its own.
		const isList = header?.startsWith("[[");
		if (header && (isList || plain.length > 0 || nested.length === 0))
			writeHeader(header);
		for (const [name, value] of plain)
			lines.push(`${writeName(name)} = ${writeValue(value, name)}`);
		for (const [name, value] of nested) {
			const inner = [...path, writeName(name)];
			const address = inner.join(".");
			if (value instanceof Map) writeTable(value, inner, `[${address}]`);
			else
				for (const item of value)
					writeTable(item, inner, `[[${address}]]`);
		}
	};
	writeTable(data, []);
	return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}
