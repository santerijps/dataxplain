/** Keeps a copy of the app itself, so that it opens without a connection. */

/** Set by the build: every file of the app, with a hash of what's in it. */
declare const FILES: { path: string; integrity: string }[];
declare const VERSION: string;

/** Other projects can share this address, and their caches must be left alone. */
const PREFIX = "dataxplain-";
const CACHE = PREFIX + VERSION;

// TypeScript can't describe pages and service workers in the same project.
interface WaitEvent extends Event {
	waitUntil(work: Promise<unknown>): void;
}
interface RequestEvent extends Event {
	request: Request;
	respondWith(response: Promise<Response>): void;
}
declare const clients: { claim(): Promise<void> };
declare function skipWaiting(): Promise<void>;

async function install() {
	const cache = await caches.open(CACHE);
	// If a file doesn't match its hash, such as halfway through a deployment,
	// nothing is installed and the browser tries again on the next visit.
	await cache.addAll(
		FILES.map(
			({ path, integrity }) =>
				new Request(path, { cache: "no-cache", integrity }),
		),
	);
	// Without this, a new version waits until every tab is closed.
	await skipWaiting();
}

/** Keeps the version before this one, which open tabs may still be using. */
async function activate() {
	const versions = (await caches.keys()).filter(
		(name) => name.startsWith(PREFIX) && name !== CACHE,
	);
	for (const name of versions.slice(0, -1)) await caches.delete(name);
	await clients.claim();
}

async function answer(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	const saved =
		request.mode === "navigate"
			? await cache.match("./")
			: ((await cache.match(request)) ?? (await caches.match(request)));
	return saved ?? fetch(request);
}

addEventListener("install", (event) =>
	(event as WaitEvent).waitUntil(install()),
);
addEventListener("activate", (event) =>
	(event as WaitEvent).waitUntil(activate()),
);
addEventListener("fetch", (event) => {
	const { request } = event as RequestEvent;
	const scope = new URL("./", location.href).href;
	if (request.method === "GET" && request.url.startsWith(scope))
		(event as RequestEvent).respondWith(answer(request));
});
