import { useEffect, useRef, useState } from "preact/hooks";
import { Empty } from "./empty";
import { formatSize } from "./format";
import { askToExplain, cancel, warmUp } from "./reader";
import { Result } from "./result";
import type { DataType } from "./types";
import type { ExplainResponse } from "./worker";

type Success = Extract<ExplainResponse, { ok: true }>;

type State =
	| { view: "empty"; problem?: string }
	| { view: "reading"; size: number }
	| { view: "result"; result: Success; id: number };

const MAX_SIZE = 50 * 1024 ** 2;
/** Shorter waits go unnoticed, and showing them would only flicker. */
const SHOW_READING_AFTER = 200;

const PROBLEMS = {
	empty: "There was no text in that.",
	binary: "That isn't text, so it can't be explained.",
	large: `That is over ${formatSize(MAX_SIZE)}, which is too large to read here.`,
	failed: "Something went wrong while reading that.",
};

export function App() {
	const [state, setState] = useState<State>({ view: "empty" });
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const nextId = useRef(0);

	const showEmpty = (problem?: string) => {
		clearTimeout(timer.current);
		cancel();
		setState({ view: "empty", problem });
	};

	const explain = (source: string | File, type?: DataType) => {
		clearTimeout(timer.current);
		const size = typeof source === "string" ? source.length : source.size;
		if (size > MAX_SIZE) return showEmpty(PROBLEMS.large);
		timer.current = setTimeout(
			() => setState({ view: "reading", size }),
			SHOW_READING_AFTER,
		);
		askToExplain(
			{ source, type },
			(response) => {
				clearTimeout(timer.current);
				if (!response.ok) return showEmpty(PROBLEMS[response.reason]);
				setState({
					view: "result",
					result: response,
					id: nextId.current++,
				});
			},
			() => showEmpty(PROBLEMS.failed),
		);
	};

	useEffect(() => {
		warmUp();
		const onPaste = (event: ClipboardEvent) => {
			const [file] = event.clipboardData?.files ?? [];
			const text = event.clipboardData?.getData("text/plain") ?? "";
			event.preventDefault();
			if (text === "" && file) return explain(file);
			const box = event.target;
			// Pasting into typed text explains all of it.
			explain(
				box instanceof HTMLTextAreaElement
					? box.value.slice(0, box.selectionStart) +
							text +
							box.value.slice(box.selectionEnd)
					: text,
			);
		};
		const onDragOver = (event: DragEvent) => event.preventDefault();
		const onDrop = (event: DragEvent) => {
			event.preventDefault();
			const [file] = event.dataTransfer?.files ?? [];
			const text = event.dataTransfer?.getData("text/plain") ?? "";
			if (file || text) explain(file ?? text);
		};
		document.addEventListener("paste", onPaste);
		document.addEventListener("dragover", onDragOver);
		document.addEventListener("drop", onDrop);
		return () => {
			document.removeEventListener("paste", onPaste);
			document.removeEventListener("dragover", onDragOver);
			document.removeEventListener("drop", onDrop);
		};
	}, []);

	return (
		<div class={state.view === "result" ? "app result" : "app start"}>
			<header class="top">
				<span class="brand">
					<Logo />
					Dataxplain
				</span>
				{state.view === "result" && (
					<button
						type="button"
						class="button"
						onClick={() => showEmpty()}
					>
						Paste something else
					</button>
				)}
			</header>
			<main>
				{state.view === "empty" && (
					<Empty problem={state.problem} onExplain={explain} />
				)}
				{state.view === "reading" && (
					<div class="reading" role="status">
						<h1 class="lead">Reading {formatSize(state.size)}</h1>
						<progress aria-label="Reading data" />
						<button
							type="button"
							class="button"
							onClick={() => showEmpty()}
						>
							Cancel
						</button>
					</div>
				)}
				{state.view === "result" && (
					<Result
						key={state.id}
						source={state.result.source}
						explanation={state.result.explanation}
						onPickType={(type) =>
							explain(state.result.source, type)
						}
					/>
				)}
			</main>
			<footer class="foot">
				<p>
					Your data stays in this browser. Nothing is uploaded or
					saved.
				</p>
				{/* A new tab, so that the data on this page isn't lost. */}
				<a
					href="https://github.com/santerijps/dataxplain"
					target="_blank"
					rel="noopener noreferrer"
				>
					Source code on GitHub
				</a>
			</footer>
		</div>
	);
}

function Logo() {
	return (
		<svg viewBox="0 0 32 32" aria-hidden="true">
			<rect width="32" height="32" rx="7" class="ink" />
			<rect x="5" y="12" width="22" height="8" rx="2" class="band" />
			<path
				d="M8 8h11M8 24h8"
				class="line"
				stroke-width="2.5"
				stroke-linecap="round"
			/>
			<path
				d="M8 16h16"
				class="line dark"
				stroke-width="2.5"
				stroke-linecap="round"
			/>
		</svg>
	);
}
