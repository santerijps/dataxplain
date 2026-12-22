import { afterAll, expect, test } from "bun:test";
import { warmUp } from "../src/reader";

const started: string[] = [];
const RealWorker = globalThis.Worker;
globalThis.Worker = class {
	constructor(address: string | URL) {
		started.push(String(address));
	}
} as unknown as typeof Worker;
globalThis.location ??= { href: "https://example.com/app/" } as Location;

afterAll(() => {
	globalThis.Worker = RealWorker;
});

// The worker handles everything that is pasted. Started straight from its address,
// it would escape the page's security policy and could contact other sites.
test("starts the worker under the page's security policy", async () => {
	warmUp();
	expect(started).toHaveLength(1);
	expect(started[0]).toStartWith("blob:");
	expect(await (await fetch(started[0] ?? "")).text()).toMatch(
		/^import "https?:.*\/worker\.js";$/,
	);
});
