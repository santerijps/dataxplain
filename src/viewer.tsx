import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { highlightJson } from "./highlight";
import type { ReadyOutput } from "./worker";

/** Must match the line height of .code in styles.css. */
const LINE_HEIGHT = 23;
/** Above this, only the lines in view are drawn. */
const DRAW_ALL = 1000;
const EXTRA_LINES = 40;
/** Browsers stop laying out elements taller than about 17 million pixels. */
const MAX_LINES = 700_000;
/** Keeps a minified file on one line from freezing the page. */
const MAX_LINE_LENGTH = 5000;

export function Viewer({ output }: { output: ReadyOutput }) {
	const { title, text, language, lineStarts, error } = output;
	const box = useRef<HTMLDivElement>(null);
	const [first, setFirst] = useState(0);

	const lines = Math.min(lineStarts.length, MAX_LINES);
	// The message takes a row of its own, right after the line it is about.
	const messageRow = error ? error.line : -1;
	const rows = lines + (error ? 1 : 0);
	const isWindowed = rows > DRAW_ALL;
	const from = isWindowed ? Math.max(0, first - EXTRA_LINES) : 0;
	const [height, setHeight] = useState(0);
	const to = isWindowed
		? Math.min(rows, first + Math.ceil(height / LINE_HEIGHT) + EXTRA_LINES)
		: rows;

	useLayoutEffect(() => {
		const element = box.current;
		if (!element) return;
		const observer = new ResizeObserver(() =>
			setHeight(element.clientHeight),
		);
		observer.observe(element);
		if (error) element.scrollTop = (error.line - 6) * LINE_HEIGHT;
		return () => observer.disconnect();
	}, []);

	let isCut = lineStarts.length > MAX_LINES;
	const drawn = [];
	for (let row = from; row < to; row++) {
		if (row === messageRow) {
			drawn.push(
				<div key="message" class="line wrong message">
					{error?.message}
				</div>,
			);
			continue;
		}
		const index = row > messageRow && error ? row - 1 : row;
		const start = lineStarts[index] ?? 0;
		const end = (lineStarts[index + 1] ?? text.length + 1) - 1;
		const isLong = end - start > MAX_LINE_LENGTH;
		isCut ||= isLong;
		const line = text
			.slice(start, isLong ? start + MAX_LINE_LENGTH : end)
			.replace(/\r$/, "");
		drawn.push(
			<div
				key={index}
				class={error?.line === index + 1 ? "line wrong" : "line"}
				data-line={index + 1}
			>
				{language === "json" ? highlightJson(line) : line}
				{isLong && " …"}
			</div>,
		);
	}

	return (
		<section class="output">
			<div class="bar">
				<h2>{title}</h2>
				<Copy text={text} label={title} />
			</div>
			{isCut && (
				<p class="cut">
					Some of this is too long to show in full. Copy includes
					everything.
				</p>
			)}
			<div
				class="code"
				ref={box}
				role="region"
				aria-label={title}
				tabIndex={0}
				onScroll={(event) => {
					if (isWindowed)
						setFirst(
							Math.floor(
								event.currentTarget.scrollTop / LINE_HEIGHT,
							),
						);
				}}
			>
				<div
					class="lines"
					style={{ height: `${rows * LINE_HEIGHT}px` }}
				>
					<div
						style={{
							transform: `translateY(${from * LINE_HEIGHT}px)`,
						}}
					>
						{drawn}
					</div>
				</div>
			</div>
		</section>
	);
}

function Copy({ text, label }: { text: string; label: string }) {
	const [status, setStatus] = useState("Copy");
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setStatus("Copied");
		} catch {
			setStatus("Couldn't copy");
		}
		setTimeout(() => setStatus("Copy"), 1500);
	};
	return (
		<button type="button" class="button main" onClick={copy}>
			<span aria-live="polite">{status}</span>
			<span class="hidden"> {label}</span>
		</button>
	);
}
