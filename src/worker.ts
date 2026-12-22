import { explain } from "./explain";
import type { DataType, Explanation, Output } from "./types";

export interface WorkerRequest {
	source: string | File;
	type?: DataType;
}

/** Where each line starts, worked out here so that the page never has to. */
export interface ReadyOutput extends Output {
	lineStarts: Uint32Array<ArrayBuffer>;
}

export interface ReadyExplanation extends Omit<Explanation, "outputs"> {
	outputs: ReadyOutput[];
}

export type WorkerResponse =
	| {
			ok: true;
			/** Kept by the page, so that another type can be picked. */
			source: string;
			explanation: ReadyExplanation;
	  }
	| { ok: false; reason: "empty" | "binary" };

function findLines(text: string): Uint32Array<ArrayBuffer> {
	const starts = [0];
	for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
		starts.push(i + 1);
	return new Uint32Array(starts);
}

async function answer({
	source,
	type,
}: WorkerRequest): Promise<WorkerResponse> {
	const text = typeof source === "string" ? source : await source.text();
	if (text.trim() === "") return { ok: false, reason: "empty" };
	if (text.includes("\0")) return { ok: false, reason: "binary" };
	const explanation = await explain(text, { type });
	const outputs = explanation.outputs.map((output) => ({
		...output,
		// A table finds its own rows.
		lineStarts: output.table ? new Uint32Array() : findLines(output.text),
	}));
	return { ok: true, source: text, explanation: { ...explanation, outputs } };
}

addEventListener("message", async (event: MessageEvent<WorkerRequest>) => {
	try {
		postMessage(await answer(event.data));
	} catch (error) {
		// Report it as an uncaught error, so the page's error handler runs.
		reportError(error);
	}
});
