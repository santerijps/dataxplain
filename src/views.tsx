import { useRef, useState } from "preact/hooks";
import { ApiViewer } from "./api";
import { Copy } from "./copy";
import type { Change } from "./data";
import { askToConvert } from "./reader";
import { RequestsList } from "./requests";
import { Sections } from "./sections";
import { FORMATS, type Format, TYPES } from "./types";
import { ViewAs } from "./view-as";
import { Viewer } from "./viewer";
import type { ReadyExplanation, ReadyOutput } from "./worker";

interface ViewsProps {
	source: string;
	explanation: ReadyExplanation;
	/** Other parts of the data, such as the payload of a token. */
	parts: ReadyOutput[];
}

interface View {
	name: string;
	/** Missing for the explanation itself. */
	output?: ReadyOutput;
	changes: Change[];
}

const EXPLAINED: View = { name: "Explained", changes: [] };

/** The explanation, and the same data in every other format that it fits. */
export function Views({ source, explanation, parts }: ViewsProps) {
	const { sections, conversion, api, requests } = explanation;
	const [view, setView] = useState(EXPLAINED);
	const [unavailable, setUnavailable] = useState(
		conversion?.unavailable ?? {},
	);
	const [status, setStatus] = useState("");
	/** The last view that was picked, which may still be on its way. */
	const picked = useRef(EXPLAINED.name);

	const show = (next: View) => {
		picked.current = next.name;
		setStatus("");
		setView(next);
	};

	const convertTo = (to: Format) => {
		const name = TYPES[to];
		picked.current = name;
		const reason = unavailable[to];
		if (reason) return setStatus(reason);
		if (name === view.name) return setStatus("");
		if (!conversion) return;
		setStatus(`Converting to ${name}…`);
		askToConvert(
			{ source: conversion.source ?? source, from: conversion.from, to },
			(response) => {
				if (!response.ok)
					setUnavailable((known) => ({
						...known,
						[to]: response.reason,
					}));
				if (picked.current !== name) return;
				if (response.ok) show({ name, ...response });
				else setStatus(response.reason);
			},
			() => {
				if (picked.current === name)
					setStatus("Something went wrong while converting this.");
			},
		);
	};

	// An API is only ever written in JSON or YAML.
	const formats = conversion
		? FORMATS.filter(
				(format) =>
					format !== conversion.from &&
					(!api || format === "json" || format === "yaml"),
			)
		: [];
	const options = [
		{ name: EXPLAINED.name, open: () => show(EXPLAINED) },
		...parts.map((output) => ({
			name: output.title,
			open: () => show({ name: output.title, output, changes: [] }),
		})),
		...formats.map((format) => ({
			name: TYPES[format],
			unavailable: unavailable[format],
			open: () => convertTo(format),
		})),
	];

	const { name, output, changes } = view;
	return (
		<section class="views">
			{options.length > 1 && (
				<div class="bar">
					<ViewAs
						options={options.map((option) => ({
							...option,
							label: option.name,
						}))}
						current={name}
						onPick={(next) =>
							options
								.find((option) => option.name === next)
								?.open()
						}
					/>
					{output && <Copy text={output.text} label={name} />}
				</div>
			)}
			<p class="why" role="status">
				{status}
			</p>
			{changes.length > 0 && (
				<div class="changes">
					<h2>What changes in {name}</h2>
					<ul>
						{changes.map((change) => (
							<li key={change.text}>
								<ChangeText {...change} />
							</li>
						))}
					</ul>
				</div>
			)}
			{output ? (
				<Viewer key={name} output={output} />
			) : (
				<div
					class="explained"
					role="region"
					aria-label="Explanation"
					tabIndex={0}
				>
					<Sections sections={sections} />
					{api && (
						<section>
							<h2>Endpoints</h2>
							<ApiViewer api={api} />
						</section>
					)}
					{requests && (
						<section>
							<h2>Requests</h2>
							<RequestsList requests={requests} />
						</section>
					)}
				</div>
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
