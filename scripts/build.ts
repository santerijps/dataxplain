import { cp, rm } from "node:fs/promises";
import { basename } from "node:path";

const outdir = "./dist";

// Keeps pasted data in the browser: the page can only talk to its own origin.
const POLICY = [
	"default-src 'none'",
	"script-src 'self'",
	"style-src 'self'",
	"img-src 'self'",
	// The worker is started from a blob, so that this policy applies to it too.
	// The blob then loads the real file, which counts as our own address.
	"worker-src 'self' blob:",
	"connect-src 'self'",
	"base-uri 'none'",
	"form-action 'none'",
].join("; ");

await rm(outdir, { recursive: true, force: true });

// Bun doesn't bundle web workers referenced from HTML, so build the worker first
// and pass its hashed name to the page.
const worker = await Bun.build({
	entrypoints: ["./src/worker.ts"],
	outdir,
	target: "browser",
	minify: true,
	// Readers for some types are separate files, downloaded when needed.
	splitting: true,
	naming: "[name]-[hash].[ext]",
});
const workerFile = worker.outputs.find(({ kind }) => kind === "entry-point");
if (!workerFile) throw new Error("The worker was not built");

await Bun.build({
	entrypoints: ["./src/index.html"],
	outdir,
	target: "browser",
	minify: true,
	define: {
		WORKER_URL: JSON.stringify(`./${basename(workerFile.path)}`),
		SERVICE_WORKER_URL: JSON.stringify("./service-worker.js"),
	},
});

const page = `${outdir}/index.html`;
const charset = /<meta charset="utf-8"\s*\/?>/i;
const html = await Bun.file(page).text();
if (!charset.test(html)) throw new Error("Can't find where to add the policy");
await Bun.write(
	page,
	html.replace(
		charset,
		(tag) =>
			`${tag}<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
	),
);

// Lists every file above, so that the app can open without a connection.
const files = [];
for (const path of [...new Bun.Glob("*").scanSync(outdir)].sort()) {
	const bytes = await Bun.file(`${outdir}/${path}`).bytes();
	const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("base64");
	files.push({
		path: path === "index.html" ? "./" : `./${path}`,
		integrity: `sha256-${hash}`,
	});
}
const serviceWorker = await Bun.build({
	entrypoints: ["./src/service-worker.ts"],
	outdir,
	target: "browser",
	minify: true,
	define: {
		FILES: JSON.stringify(files),
		VERSION: JSON.stringify(Bun.hash(JSON.stringify(files)).toString(36)),
	},
});
if (!serviceWorker.success) throw new Error("The service worker was not built");

// For crawlers. Copied last, so that the app doesn't save them for use offline.
await cp("./public", outdir, { recursive: true });

for (const path of new Bun.Glob("*").scanSync(outdir)) {
	const bytes = await Bun.file(`${outdir}/${path}`).bytes();
	const gzipped = (Bun.gzipSync(bytes).length / 1024).toFixed(1);
	console.log(`${path}  ${gzipped} KB compressed`);
}
