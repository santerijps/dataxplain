import index from "../src/index.html";

// Bun doesn't bundle web workers referenced from HTML, so serve the worker separately.
const server = Bun.serve({
	port: Number(process.env.PORT ?? 3000),
	development: true,
	routes: {
		"/": index,
		"/worker.js": async () => {
			const { outputs } = await Bun.build({
				entrypoints: ["./src/worker.ts"],
				target: "browser",
			});
			return new Response(outputs[0]);
		},
	},
});

console.log(`Dataxplain is running at ${server.url}`);
