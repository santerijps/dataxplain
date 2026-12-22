import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { OutputBar } from "./copy";
import { highlight } from "./highlight";
import { useWindow } from "./window";
import type { ReadyOutput } from "./worker";

/** Must match the line height of .code in styles.css. */
const LINE_HEIGHT = 23;
/** Browsers stop laying out elements taller than about 17 million pixels. */
const MAX_LINES = 700_000;
/** Keeps a minified file on one line from freezing the page. */
const MAX_LINE_LENGTH = 5000;

interface ViewerProps {
	output: ReadyOutput;
	/** Replaces the title and copy button. */
	heading?: ComponentChildren;
}

export function Viewer({ output, heading }: ViewerProps) {
	const { title, text, language, lineStarts, error } = output;
	const box = useRef<HTMLDivElement>(null);

	const lines = Math.min(lineStarts.length, MAX_LINES);
	// The message takes a row of its own, right after the line it is about.
	const messageRow = error ? error.line : -1;
	const rows = lines + (error ? 1 : 0);
	const { from, to, onScroll } = useWindow(box, rows, LINE_HEIGHT);

	useLayoutEffect(() => {
		if (box.current && error)
			box.current.scrollTop = (error.line - 6) * LINE_HEIGHT;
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
		const index = error && row > messageRow ? row - 1 : row;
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
				{highlight(line, language)}
				{isLong && " …"}
			</div>,
		);
	}

	return (
		<section class="output">
			{heading ?? <OutputBar title={title} text={text} />}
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
				onScroll={onScroll}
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
