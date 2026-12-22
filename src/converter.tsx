import { useState } from "preact/hooks";
import { ApiViewer } from "./api";
import { Copy } from "./copy";
import type { Change } from "./data";
import { askToConvert } from "./reader";
import { TableViewer } from "./table";
import {
	type Api,
	type Convertible,
	FORMATS,
	type Format,
	TYPES,
} from "./types";
import { Viewer } from "./viewer";
import type { ReadyOutput } from "./worker";

interface ConverterProps {
	source: string;
	conversion: Convertible;
	original: ReadyOutput;
	api?: Api;
}

interface View {
	format: Format | "endpoints";
	output: ReadyOutput;
	changes: Change[];
}

/** Shows the data in its own format, or in any other that it fits. */
export function Converter({
	source,
	conversion,
	original,
	api,
}: ConverterProps) {
	const { from } = conversion;
	const [view, setView] = useState<View>({
		format: api ? "endpoints" : from,
		output: original,
		changes: [],
	});
	const [unavailable, setUnavailable] = useState(conversion.unavailable);
	const [status, setStatus] = useState("");

	// The original always comes first for CSV, because it is shown as a table.
	let formats: readonly View["format"][] = FORMATS;
	if (from === "csv") formats = ["csv", "json", "yaml", "toml"];
	// An API is only ever written in these two.
	if (api) formats = ["endpoints", from, from === "json" ? "yaml" : "json"];
	const nameOf = (format: View["format"]) => {
		if (format === "endpoints") return "Endpoints";
		return format === "csv" && from === "csv" ? "Table" : TYPES[format];
	};

	const pick = (to: View["format"]) => {
		if (to === "endpoints") {
			setStatus("");
			return setView({ format: to, output: original, changes: [] });
		}
		const reason = unavailable[to];
		if (reason) return setStatus(reason);
		if (to === view.format) return setStatus("");
		if (to === from) {
			setStatus("");
			return setView({ format: from, output: original, changes: [] });
		}
		setStatus(`Converting to ${TYPES[to]}…`);
		askToConvert(
			{ source, from, to },
			(response) => {
				if (response.ok) {
					setStatus("");
					setView({ format: to, ...response });
				} else {
					setStatus(response.reason);
					setUnavailable((known) => ({
						...known,
						[to]: response.reason,
					}));
				}
			},
			() => setStatus("Something went wrong while converting this."),
		);
	};

	const reasonFor = (format: View["format"]) =>
		format === "endpoints" ? undefined : unavailable[format];
	const { output, changes, format } = view;
	return (
		<section class="output">
			<div class="bar">
				<fieldset class="formats">
					<legend>View as</legend>
					{formats.map((option) => (
						<button
							key={option}
							type="button"
							aria-pressed={option === format}
							aria-disabled={reasonFor(option) ? true : undefined}
							title={reasonFor(option)}
							onClick={() => pick(option)}
						>
							{nameOf(option)}
						</button>
					))}
				</fieldset>
				{format !== "endpoints" && (
					<Copy text={output.text} label={nameOf(format)} />
				)}
			</div>
			<p class="why" role="status">
				{status}
			</p>
			{changes.length > 0 && (
				<div class="changes">
					<h3>What changes in {nameOf(format)}</h3>
					<ul>
						{changes.map((change) => (
							<li key={change.text}>
								<ChangeText {...change} />
							</li>
						))}
					</ul>
				</div>
			)}
			{api && format === "endpoints" ? (
				<ApiViewer api={api} />
			) : output.table ? (
				<TableViewer output={output} table={output.table} />
			) : (
				<Viewer key={format} output={output} />
			)}
		</section>
	);
}

function ChangeText({ text, names, more }: Change) {
	if (names.length === 0) return <>{text}.</>;
	return (
		<>
			{text}:{" "}
			{names.map((name, i) => (
				<span key={name}>
					{i > 0 && ", "}
					<code>{name}</code>
				</span>
			))}
			{more > 0 && ` and ${more} more`}.
		</>
	);
}
