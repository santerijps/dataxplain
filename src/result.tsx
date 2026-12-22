import { useEffect, useRef } from "preact/hooks";
import { Converter } from "./converter";
import { OutputBar } from "./copy";
import { RequestsViewer } from "./requests";
import { type DataType, type Fact, type Section, TYPES } from "./types";
import { Viewer } from "./viewer";
import type { ReadyExplanation } from "./worker";

interface ResultProps {
	source: string;
	explanation: ReadyExplanation;
	onPickType: (type: DataType) => void;
}

const typeNames = Object.entries(TYPES) as [DataType, string][];

export function Result({ source, explanation, onPickType }: ResultProps) {
	const {
		type,
		suffix,
		alternative,
		summary,
		sections,
		outputs,
		conversion,
		api,
		requests,
	} = explanation;
	const [first] = outputs;
	const heading = useRef<HTMLHeadingElement>(null);

	// Tells screen readers what was found, and lets the next paste work anywhere.
	useEffect(() => heading.current?.focus(), []);

	return (
		<>
			<h1 class="hidden" tabIndex={-1} ref={heading}>
				This is {TYPES[type]} {suffix}
			</h1>
			<div class="lead">
				<label for="type">This is</label>{" "}
				<select
					id="type"
					aria-label="Data type"
					value={type}
					onChange={(event) =>
						onPickType(event.currentTarget.value as DataType)
					}
				>
					{typeNames.map(([value, name]) => (
						<option key={value} value={value}>
							{name}
						</option>
					))}
				</select>{" "}
				{suffix}
			</div>
			<p class="summary">{summary}</p>
			{alternative && (
				<div class="row alternative">
					<p>Not right?</p>
					<button
						type="button"
						class="button"
						onClick={() => onPickType(alternative)}
					>
						Read it as {TYPES[alternative]}
					</button>
				</div>
			)}
			<div class="result">
				<div>
					{sections.map((section) => (
						<section key={section.title}>
							<h2>{section.title}</h2>
							<SectionBody section={section} />
						</section>
					))}
				</div>
				<div>
					{requests && first ? (
						<RequestsViewer requests={requests} original={first} />
					) : conversion && first ? (
						<Converter
							source={conversion.source ?? source}
							conversion={conversion}
							original={first}
							api={api}
						/>
					) : (
						outputs.map((output) => (
							<section class="output" key={output.title}>
								<OutputBar
									title={output.title}
									text={output.text}
								/>
								<Viewer output={output} />
							</section>
						))
					)}
				</div>
			</div>
		</>
	);
}

function SectionBody({ section }: { section: Section }) {
	switch (section.kind) {
		case "facts":
			return <Facts facts={section.facts} />;
		case "claims":
			return <Facts facts={section.facts} class="claims" />;
		case "columns":
			return (
				<table class="columns">
					<thead>
						<tr>
							<th scope="col">Name</th>
							<th scope="col">Type</th>
							<th scope="col">Blank</th>
						</tr>
					</thead>
					<tbody>
						{section.columns.map(({ name, type, blank }, i) => (
							<tr key={i}>
								<td>
									<code>{name}</code>
								</td>
								<td>{type}</td>
								<td>{blank}</td>
							</tr>
						))}
						{section.more > 0 && (
							<tr>
								<td colSpan={3}>And {section.more} more</td>
							</tr>
						)}
					</tbody>
				</table>
			);
		case "lifetime":
			return (
				<>
					<div class="lifetime" aria-hidden="true">
						<div class="track">
							<i style={{ width: `${section.filled * 100}%` }} />
						</div>
						<div class="ends">
							<span>{section.start}</span>
							<span>{section.end}</span>
						</div>
					</div>
					<Facts facts={section.facts} />
				</>
			);
		case "fixes":
			return (
				<ul class="fixes">
					{section.fixes.map(({ name, text }) => (
						<li key={name + text}>
							<code>{name}</code> {text}
						</li>
					))}
					{section.more > 0 && <li>And {section.more} more.</li>}
				</ul>
			);
		case "note":
			return (
				<p class="note">
					<b>{section.strong}</b> {section.text}
				</p>
			);
		case "problem":
			return (
				<div class="problem">
					<p>
						<b>{section.strong}</b> {section.text}
					</p>
					{section.excerpt && (
						<code>
							{section.excerpt[0]}
							<mark>{section.excerpt[1]}</mark>
							{section.excerpt[2]}
						</code>
					)}
				</div>
			);
	}
}

function Facts({ facts, class: className }: { facts: Fact[]; class?: string }) {
	return (
		<dl class={className}>
			{facts.map(({ label, value, raw, isName, isCode }) => (
				<div key={raw ?? label}>
					<dt>
						{isName ? <code>{label}</code> : label}
						{raw && <code class="raw">{raw}</code>}
					</dt>
					<dd>{isCode ? <code>{value}</code> : value}</dd>
				</div>
			))}
		</dl>
	);
}
