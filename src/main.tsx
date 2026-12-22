import { render } from "preact";
import { App } from "./app";

/** Set by the build. Missing in development, where saved files would get in the way. */
declare const SERVICE_WORKER_URL: string;

const root = document.getElementById("app");
if (root) render(<App />, root);

// Lets the app open without a connection from the second visit on.
if (typeof SERVICE_WORKER_URL === "string" && "serviceWorker" in navigator)
	navigator.serviceWorker.register(SERVICE_WORKER_URL).catch(() => {
		// The browser doesn't allow it here. Everything else still works.
	});
