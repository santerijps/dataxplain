import type { WorkerRequest, WorkerResponse } from "./worker";

/** Set by the build. The dev server uses a fixed address. */
declare const WORKER_URL: string;
const url = typeof WORKER_URL === "string" ? WORKER_URL : "/worker.js";

let worker: Worker | undefined;
let isBusy = false;

/** Starts the worker ahead of time, so that the first paste is instant. */
export function warmUp(): Worker {
	worker ??= new Worker(url, { type: "module" });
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

export function read(
	request: WorkerRequest,
	onDone: (response: WorkerResponse) => void,
	onError: () => void,
) {
	cancel();
	const current = warmUp();
	isBusy = true;
	current.onmessage = (event: MessageEvent<WorkerResponse>) => {
		isBusy = false;
		onDone(event.data);
	};
	current.onerror = () => {
		cancel();
		onError();
	};
	current.postMessage(request);
}
