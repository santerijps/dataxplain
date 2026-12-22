import type {
	ConvertRequest,
	ConvertResponse,
	ExplainRequest,
	ExplainResponse,
} from "./worker";

/** Set by the build. The dev server uses a fixed address. */
declare const WORKER_URL: string;
const url = typeof WORKER_URL === "string" ? WORKER_URL : "/worker.js";

let worker: Worker | undefined;
let isBusy = false;

/** Starts the worker ahead of time, so that the first paste is instant. */
export function warmUp(): Worker {
	if (worker) return worker;
	// A worker started from a blob follows the page's security policy. One started
	// straight from its address wouldn't, and could contact other sites.
	const address = new URL(url, location.href).href;
	const blob = URL.createObjectURL(
		new Blob([`import ${JSON.stringify(address)};`], {
			type: "text/javascript",
		}),
	);
	worker = new Worker(blob, { type: "module" });
	return worker;
}

/** Stops the work in progress, if any. Its answer never arrives. */
export function cancel() {
	if (!isBusy) return;
	worker?.terminate();
	worker = undefined;
	isBusy = false;
	warmUp();
}

/** Only one thing is worked on at a time: a new request replaces the last. */
function ask<Response>(
	request: ExplainRequest | ConvertRequest,
	onDone: (response: Response) => void,
	onError: () => void,
) {
	cancel();
	const current = warmUp();
	isBusy = true;
	current.onmessage = (event: MessageEvent<Response>) => {
		isBusy = false;
		onDone(event.data);
	};
	current.onerror = () => {
		cancel();
		onError();
	};
	current.postMessage(request);
}

export const askToExplain = (
	request: Omit<ExplainRequest, "kind">,
	onDone: (response: ExplainResponse) => void,
	onError: () => void,
) => ask({ kind: "explain", ...request }, onDone, onError);

export const askToConvert = (
	request: Omit<ConvertRequest, "kind">,
	onDone: (response: ConvertResponse) => void,
	onError: () => void,
) => ask({ kind: "convert", ...request }, onDone, onError);
