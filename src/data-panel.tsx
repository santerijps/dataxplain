import { Copy } from "./copy";
import { count } from "./format";
import { TableViewer } from "./table";
import { Viewer } from "./viewer";
import type { ReadyOutput } from "./worker";

const TOKEN_PARTS = ["Header", "Payload", "Signature"];

interface DataPanelProps {
	/** What the data is called, such as "Your data". */
	title: string;
	output: ReadyOutput;
	/** The parts of a token, which is shown instead of the output. */
	token?: string[];
}

/** The data that was pasted, laid out to be easy to read. */
export function DataPanel({ title, output, token }: DataPanelProps) {
	const text = token ? token.join(".") : output.text;
	let size = count(output.lineStarts.length, "line");
	if (token) size = count(text.length, "character");
	else if (output.table) size = count(output.table.rowStarts.length, "row");

	return (
		<section class="data">
			<div class="bar">
				<h2>{title}</h2>
				<span class="quiet">{size}</span>
				<Copy text={text} label={title} />
			</div>
			{token ? (
				<div
					class="token"
					role="region"
					aria-label={title}
					tabIndex={0}
				>
					{TOKEN_PARTS.map((name, i) => (
						<div key={name}>
							<h3>{name}</h3>
							<code>{token[i] || "Empty"}</code>
						</div>
					))}
				</div>
			) : output.table ? (
				<TableViewer output={output} table={output.table} />
			) : (
				<Viewer output={{ ...output, title }} />
			)}
		</section>
	);
}
