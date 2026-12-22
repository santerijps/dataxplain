import type { Conversion } from "./convert";
import { explain } from "./explain";
import type { DataType, Explanation, Format, Output } from "./types";

export interface ExplainRequest {
	kind: "explain";
	source: string | File;
	type?: DataType;
}

export interface ConvertRequest {
	kind: "convert";
	source: string;
	from: Format;
	to: Format;
}

/** Where each line starts, worked out here so that the page never has to. */
export interface ReadyOutput extends Output {
	lineStarts: Uint32Array<ArrayBuffer>;
}

export interface ReadyExplanation extends Omit<Explanation, "outputs"> {
	outputs: ReadyOutput[];
}

export type ExplainResponse =
	| {
			ok: true;
			/** Kept by the page, so that another type can be picked. */
			source: string;
			explanation: ReadyExplanation;
	  }
	| { ok: false; reason: "empty" | "binary" };

export type ConvertResponse =
	| (Omit<Extract<Conversion, { ok: true }>, "output"> & {
			output: ReadyOutput;
	  })
	| Extract<Conversion, { ok: false }>;

function findLines(text: string): Uint32Array<ArrayBuffer> {
	const starts = [0];
	for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
		starts.push(i + 1);
	return new Uint32Array(starts);
}

const prepare = (output: Output): ReadyOutput => ({
	...output,
	// A table finds its own rows.
	lineStarts: output.table ? new Uint32Array() : findLines(output.text),
});

async function answerConvert({
	source,
	from,
	to,
}: ConvertRequest): Promise<ConvertResponse> {
	// Only downloaded when someone converts something.
	const { convert } = await import("./convert");
	const result = await convert(source, from, to);
	return result.ok ? { ...result, output: prepare(result.output) } : result;
}

async function answerExplain({
	source,
	type,
}: ExplainRequest): Promise<ExplainResponse> {
	const text = typeof source === "string" ? source : await source.text();
	if (text.trim() === "") return { ok: false, reason: "empty" };
	if (text.includes("\0")) return { ok: false, reason: "binary" };
	const explanation = await explain(text, { type });
	const outputs = explanation.outputs.map(prepare);
	return { ok: true, source: text, explanation: { ...explanation, outputs } };
}

addEventListener(
	"message",
	async (event: MessageEvent<ExplainRequest | ConvertRequest>) => {
		try {
			const request = event.data;
			postMessage(
				request.kind === "convert"
					? await answerConvert(request)
					: await answerExplain(request),
			);
		} catch (error) {
			// Report it as an uncaught error, so the page's error handler runs.
			reportError(error);
		}
	},
);
