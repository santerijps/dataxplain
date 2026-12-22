import { Changes, ConversionError, type Change, type Data } from "./data";
import { readCsvData, writeCsv } from "./csv-data";
import { readJsonData, writeJson } from "./json-data";
import { writeToml } from "./toml-write";
import type { Format, Output } from "./types";
import { writeYaml } from "./yaml-write";

export type Conversion =
	| { ok: true; output: Output; changes: Change[] }
	| { ok: false; reason: string };

const writers: Record<Format, (data: Data, changes: Changes) => string> = {
	json: writeJson,
	yaml: writeYaml,
	toml: writeToml,
	csv: writeCsv,
};

async function readData(
	source: string,
	from: Format,
	changes: Changes,
): Promise<Data> {
	switch (from) {
		case "json":
			return readJsonData(source, changes);
		case "csv":
			return readCsvData(source, changes);
		case "yaml":
			return (await import("./yaml")).readYamlData(source, changes);
		case "toml":
			return (await import("./toml")).readTomlData(source, changes);
	}
}

/** Converts data that has already been read once without mistakes. */
export async function convert(
	source: string,
	from: Format,
	to: Format,
): Promise<Conversion> {
	const changes = new Changes();
	try {
		const data = await readData(
			source.replace(/^\uFEFF/, ""),
			from,
			changes,
		);
		return {
			ok: true,
			output: {
				title: "Converted",
				text: writers[to](data, changes),
				language: to === "csv" ? "text" : to,
			},
			changes: changes.list(),
		};
	} catch (error) {
		if (error instanceof ConversionError)
			return { ok: false, reason: error.message };
		// The call stack ran out.
		if (error instanceof RangeError)
			return {
				ok: false,
				reason: "This is nested too deeply to convert.",
			};
		throw error;
	}
}
