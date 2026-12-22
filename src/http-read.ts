/** Reads .http and .rest files, in the styles of VS Code's REST Client and JetBrains. */

export interface Entry {
	name: string;
	value: string;
	/** Counted from 1. */
	line: number;
}

export interface HttpRequest {
	line: number;
	method: string;
	/** The address as written, on a single line. */
	target: string;
	/** Written after ###, or in a comment. */
	title: string;
	/** What other requests call it. */
	name: string;
	about: string;
	headers: Entry[];
	body: { text: string; line: number };
	/** Files sent as the body. */
	files: string[];
	hasScriptBefore: boolean;
	hasScriptAfter: boolean;
	savesTo: string;
}

export interface HttpFile {
	requests: HttpRequest[];
	variables: Entry[];
	/** Names that are asked for when a request is sent. */
	prompts: string[];
	/** Names that scripts fill in. */
	scripted: string[];
	/** Lines that should be a request, but aren't. */
	unknown: number[];
	/** Lines among the headers that aren't one. */
	notHeaders: number[];
	/** Whether something could only come from a request, not from prose. */
	isCertain: boolean;
}

const METHOD =
	"GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|CONNECT|QUERY|GRAPHQL|WEBSOCKET|GRPC|LIST|PROPFIND|REPORT";
const START = new RegExp(`^(${METHOD})\\s+`);
const VERSION = /\sHTTP\/\d(?:\.\d)?$/;
const ADDRESS =
	/^(?:(?:https?|wss?):\/\/|\{\{|\/|\*$|\[|localhost\b|[\w-]+(?:\.[\w-]+)+(?:[:/?]|$)|[\w.-]+:\d+)/i;
const VARIABLE = /^@([^\s=]+)\s*=\s*(.*)$/;
const HEADER = /^([\w!#$%&'*+.^`|~-]+)\s*:\s*(.*)$/;
const COMMENT = /^\s*(?:#|\/\/)(?!##)\s?(.*)$/;
/** Quickly rules out most other data. */
const COULD_START = new RegExp(
	`^(?:(?:${METHOD}|curl)\\s|https?://|\\{\\{|[@#]|//|<\\s*\\{%)`,
);

function readRequestLine(line: string) {
	const text = line.trim();
	const [start = "", method] = START.exec(text) ?? [];
	const [version = ""] = VERSION.exec(text) ?? [];
	const target = text
		.slice(start.length, text.length - version.length)
		.trim();
	const bare = target.replace(/\{\{[^{}]*\}\}/g, "x");
	if (!ADDRESS.test(target) || /\s/.test(bare)) return undefined;
	// Without a method, only a complete address is clearly a request.
	if (!method && !/^(?:https?:\/\/|\{\{[^{}]+\}\}\/)/i.test(target))
		return undefined;
	return { method: method ?? "GET", target, version };
}

/** Returns nothing if the text doesn't start like a file with requests. */
export function readHttp(text: string): HttpFile | undefined {
	if (!COULD_START.test(text.trimStart())) return undefined;
	const lines = text.split(/\r?\n/);
	const file: HttpFile = {
		requests: [],
		variables: [],
		prompts: [],
		scripted: [],
		unknown: [],
		notHeaders: [],
		isCertain: false,
	};

	let i = 0;
	const isEnd = () => i >= lines.length || lines[i]?.startsWith("###");
	const current = () => lines[i] ?? "";

	/** Moves past a script, and notes which variables it sets. */
	const skipScript = () => {
		file.isCertain = true;
		const from = i;
		while (!isEnd() && !current().includes("%}")) i++;
		const script = lines.slice(from, i + 1).join("\n");
		for (const [, name = ""] of script.matchAll(
			/\.set\(\s*["'`]([^"'`]+)/g,
		))
			file.scripted.push(name);
		if (!isEnd()) i++;
	};
	const readVariable = (line: string): boolean => {
		const [, name, value = ""] = VARIABLE.exec(line) ?? [];
		if (name === undefined) return false;
		file.variables.push({ name, value: value.trim(), line: i + 1 });
		return true;
	};

	while (i < lines.length) {
		let title = "";
		if (current().startsWith("###")) {
			title = current().replace(/^#+/, "").trim();
			i++;
		}
		const request: HttpRequest = {
			line: 0,
			method: "",
			target: "",
			title,
			name: "",
			about: "",
			headers: [],
			body: { text: "", line: 0 },
			files: [],
			hasScriptBefore: false,
			hasScriptAfter: false,
			savesTo: "",
		};
		const comments: string[] = [];
		const readComment = (line: string): boolean => {
			const [, comment] = COMMENT.exec(line) ?? [];
			if (comment === undefined) return false;
			const [, key, rest = ""] =
				/^@([\w-]+)[\s=]*(.*)$/.exec(comment.trim()) ?? [];
			if (key === undefined) {
				if (comment.trim()) comments.push(comment.trim());
				return true;
			}
			if (key === "name") request.name = rest.trim();
			if (key === "prompt") file.prompts.push(rest.split(/\s/)[0] ?? "");
			file.isCertain = true;
			return true;
		};

		// Whatever comes before the request itself
		for (; !isEnd(); i++) {
			const line = current();
			if (line.trim() === "" || readComment(line)) continue;
			if (readVariable(line)) continue;
			if (/^<\s*\{%/.test(line)) {
				request.hasScriptBefore = true;
				skipScript();
				i--;
				continue;
			}
			if (/^<\s+\S/.test(line)) {
				request.hasScriptBefore = true;
				continue;
			}
			break;
		}
		if (isEnd()) continue;

		request.line = i + 1;
		const start = readRequestLine(current());
		if (!start) {
			// Another way to write a request, which isn't explained further.
			if (/^curl\s/.test(current())) {
				request.method = "curl";
				request.target = current().slice(5).replace(/\\$/, "").trim();
				file.requests.push(request);
			} else {
				// Prose or some other data, unless requests came before it.
				if (file.requests.length === 0) return undefined;
				file.unknown.push(i + 1);
			}
			while (!isEnd()) i++;
			continue;
		}
		request.method = start.method;
		request.target = start.target;
		if (start.version || /^[A-Z]+\s.*\{\{/.test(current()))
			file.isCertain = true;
		i++;

		// A long address can go on over several lines.
		for (; !isEnd() && /^\s+\S|^[?&]/.test(current()); i++) {
			if (COMMENT.test(current()) || HEADER.test(current().trim())) break;
			request.target += current()
				.trim()
				.replace(/\s+HTTP\/[\d.]+$/, "")
				.replace(/\s*=\s*/, "=");
		}

		for (; !isEnd() && current().trim() !== ""; i++) {
			const line = current();
			if (readComment(line)) continue;
			const [, name, value = ""] = HEADER.exec(line.trim()) ?? [];
			if (name === undefined) {
				// Handlers don't need an empty line before them.
				if (!/^(?:>|<>|<\s)/.test(line)) file.notHeaders.push(i + 1);
				break;
			}
			request.headers.push({ name, value: value.trim(), line: i + 1 });
		}
		if (request.headers.length > 0) file.isCertain = true;

		readBody();
		request.about = comments.join(" ");
		if (!request.title) {
			request.title = comments[0] ?? "";
			request.about = comments.slice(1).join(" ");
		}
		file.requests.push(request);

		function readBody() {
			while (!isEnd() && current().trim() === "") i++;
			const body: string[] = [];
			request.body.line = i + 1;
			for (; !isEnd(); i++) {
				const line = current();
				if (/^>\s*\{%/.test(line)) {
					request.hasScriptAfter = true;
					skipScript();
					i--;
				} else if (/^>>!?\s*\S/.test(line)) {
					request.savesTo = line.replace(/^>>!?\s*/, "").trim();
				} else if (/^>\s+\S+\.\w+\s*$/.test(line)) {
					request.hasScriptAfter = true;
				} else if (/^<>\s/.test(line)) {
					// An answer that was saved earlier.
					file.isCertain = true;
				} else if (/^<(?:@\w*)?\s+\S/.test(line)) {
					request.files.push(
						line.replace(/^<(?:@\w*)?\s+/, "").trim(),
					);
					// Keeps its place in a form with several parts.
					body.push(line);
				} else body.push(line);
			}
			// Settings for the next request, written after this one.
			const isSettings = body.every(
				(line) =>
					line.trim() === "" ||
					VARIABLE.test(line) ||
					COMMENT.test(line),
			);
			if (isSettings) {
				const after = i;
				i = request.body.line - 1;
				for (; i < after; i++) readVariable(current());
				i = after;
				return;
			}
			const text = body.join("\n").trimEnd();
			const isOnlyFile =
				request.files.length > 0 && !text.trim().includes("\n");
			request.body.text = isOnlyFile ? "" : text;
		}
	}
	if (file.requests.length === 0) return undefined;
	if (file.variables.length > 0) file.isCertain = true;
	return file;
}
