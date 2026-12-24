import { useEffect, useRef } from "preact/hooks";
import { DataPanel } from "./data-panel";
import { type DataType, type LifetimeSection, TYPES } from "./types";
import { Views } from "./views";
import type { ReadyExplanation } from "./worker";

interface ResultProps {
	source: string;
	explanation: ReadyExplanation;
	onPickType: (type: DataType) => void;
}

const typeNames = Object.entries(TYPES) as [DataType, string][];

export function Result({ source, explanation, onPickType }: ResultProps) {
	const { type, suffix, alternative, summary, sections, outputs, token } =
		explanation;
	const [first, ...others] = outputs;
	const lifetime = sections.find((section) => section.kind === "lifetime");
	const heading = useRef<HTMLHeadingElement>(null);

	// Tells screen readers what was found, and lets the next paste work anywhere.
	useEffect(() => heading.current?.focus(), []);

	return (
		<>
			<div class="answer">
				<div class="kind">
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
				<h1 tabIndex={-1} ref={heading}>
					<span class="hidden">
						This is {TYPES[type]} {suffix}.{" "}
					</span>
					{summary}
				</h1>
				{alternative && (
					<div class="row">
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
				{lifetime && <Lifetime {...lifetime} />}
			</div>
			<div class="split">
				<Views
					source={source}
					explanation={explanation}
					parts={token ? outputs : others}
				/>
				{first && (
					<DataPanel
						title={
							first.title === "Decoded content"
								? first.title
								: "Your data"
						}
						output={first}
						token={token}
					/>
				)}
			</div>
		</>
	);
}

/** The dates themselves are listed in the explanation. */
function Lifetime({ filled, start, end }: LifetimeSection) {
	return (
		<div class="lifetime" aria-hidden="true">
			<div class="track">
				<i style={{ width: `${filled * 100}%` }} />
			</div>
			<div class="ends">
				<span>{start}</span>
				<span>{end}</span>
			</div>
		</div>
	);
}
