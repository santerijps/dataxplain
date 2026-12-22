import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { OutputBar } from "./copy";
import { readRows } from "./csv";
import type { Table } from "./types";
import { useWindow } from "./window";
import type { ReadyOutput } from "./worker";

/** Must match the row height of .table in styles.css. */
const ROW_HEIGHT = 37;
/** Browsers stop laying out elements taller than about 17 million pixels. */
const MAX_ROWS = 440_000;
const MAX_COLUMNS = 100;
const MAX_CELL_LENGTH = 300;

interface TableViewerProps {
	output: ReadyOutput;
	table: Table;
	/** Replaces the title and copy button. */
	heading?: ComponentChildren;
}

export function TableViewer({ output, table, heading }: TableViewerProps) {
	const { title, text } = output;
	const { delimiter, rowStarts } = table;
	const box = useRef<HTMLDivElement>(null);
	const rows = Math.min(rowStarts.length, MAX_ROWS);
	const columns = table.columns.slice(0, MAX_COLUMNS);
	const { from, to, onScroll } = useWindow(box, rows, ROW_HEIGHT);
	const isCut =
		rows < rowStarts.length || columns.length < table.columns.length;

	const drawn = [];
	for (let row = from; row < to; row++) {
		const line = text.slice(rowStarts[row], rowStarts[row + 1]);
		const cells = readRows(line, delimiter).next().value;
		drawn.push(
			<tr key={row} aria-rowindex={row + 2}>
				<td class="number">{row + 1}</td>
				{columns.map((_, i) => {
					const cell =
						typeof cells === "object" && "cells" in cells
							? (cells.cells[i] ?? "")
							: "";
					return cell.trim() === "" ? (
						<td key={i} class="blank">
							blank
						</td>
					) : (
						<td key={i} title={cell.length > 30 ? cell : undefined}>
							{cell.slice(0, MAX_CELL_LENGTH)}
						</td>
					);
				})}
			</tr>,
		);
	}

	return (
		<section class="output">
			{heading ?? <OutputBar title={title} text={text} />}
			{isCut && (
				<p class="cut">
					This is too large to show in full. Copy includes everything.
				</p>
			)}
			<div
				class="table"
				ref={box}
				role="region"
				aria-label={title}
				tabIndex={0}
				onScroll={onScroll}
			>
				<table aria-rowcount={rowStarts.length + 1}>
					<colgroup>
						<col style={{ width: "4.5rem" }} />
						{columns.map(({ width }, i) => (
							<col
								key={i}
								style={{
									width: `calc(${Math.min(Math.max(width, 5), 36) + 1}ch + 1.75rem)`,
								}}
							/>
						))}
					</colgroup>
					<thead>
						<tr aria-rowindex={1}>
							<th scope="col" class="number">
								<span class="hidden">Row</span>
							</th>
							{columns.map(({ name }, i) => (
								<th key={i} scope="col" title={name}>
									{name}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						<Spacer rows={from} />
						{drawn}
						<Spacer rows={rows - to} />
					</tbody>
				</table>
			</div>
		</section>
	);
}

/** Stands in for rows that aren't drawn, so that the scrollbar is right. */
function Spacer({ rows }: { rows: number }) {
	if (rows <= 0) return null;
	return (
		<tr class="spacer" aria-hidden="true">
			<td style={{ height: `${rows * ROW_HEIGHT}px` }} />
		</tr>
	);
}
