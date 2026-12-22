import { basics, glance } from "./describe";
import { count, formatNumber } from "./format";
import {
	type Entry,
	type HttpFile,
	type HttpRequest,
	readHttp,
} from "./http-read";
import { formatJson } from "./json";
import { nameMedia } from "./media";
import type {
	Explanation,
	Fact,
	Fix,
	Language,
	RequestInfo,
	RequestItem,
	Section,
} from "./types";

const MAX_LISTED = 10;
const MAX_VARIABLES = 50;
/** Variables can contain each other, which could go on forever. */
const MAX_DEPTH = 10;
const MAX_FILLED = 10_000;

const USES = /\{\{([^{}]*)\}\}/g;

/** The names in {{name}}. With {{%name}}, the value is encoded for addresses. */
const readName = (inner: string) => inner.trim().replace(/^%/, "");
const findNames = (text: string) =>
	Array.from(text.matchAll(USES), ([, inner = ""]) => readName(inner));

// Variables

/** What the names starting with $ stand for, which tools fill in by themselves. */
function describeBuiltIn(name: string): string {
	const [key = "", first = ""] = name.slice(1).split(/\s+%?/);
	if (/^(?:guid|uuid|random\.uuid)$/i.test(key))
		return "a new random ID each time";
	if (/^random/i.test(key)) return "a new random value each time";
	if (/timestamp|datetime/i.test(key)) return "the time of sending";
	if (key === "processEnv") return `from this computer's settings (${first})`;
	if (key.startsWith("env."))
		return `from this computer's settings (${key.slice(4)})`;
	if (key === "dotenv") return `from a .env file (${first})`;
	if (/token/i.test(key)) return "a sign-in token";
	return "filled in when sending";
}

/** The request whose answer (or question) a value is taken from. */
const readSource = (name: string) =>
	/^([^.\s]+)\.(?:response|request)\./.exec(name)?.[1];

class Variables {
	private readonly known = new Map<string, Entry[]>();

	constructor(private readonly file: HttpFile) {
		for (const entry of file.variables) {
			const entries = this.known.get(entry.name) ?? [];
			entries.push(entry);
			this.known.set(entry.name, entries);
		}
	}

	/** A variable can be set again further down. */
	private find(name: string, line: number): Entry | undefined {
		const entries = this.known.get(name);
		return entries?.findLast((entry) => entry.line <= line) ?? entries?.[0];
	}

	fill(text: string, line: number, depth = 0): string {
		if (depth > MAX_DEPTH) return text;
		const filled = text.replace(USES, (whole, inner: string) => {
			const entry = this.find(readName(inner), line);
			return entry ? this.fill(entry.value, line, depth + 1) : whole;
		});
		return filled.length > MAX_FILLED ? text : filled;
	}

	/** Every variable that is set or used, in order of appearance. */
	list(): Fact[] {
		const { requests, variables, prompts, scripted } = this.file;
		const used = new Set(variables.map(({ name }) => name));
		const texts = [
			...variables.map(({ value }) => value),
			...requests.flatMap(({ target, headers, body, files }) => [
				target,
				...headers.map(({ value }) => value),
				body.text,
				...files,
			]),
		];
		for (const text of texts)
			for (const name of findNames(text))
				if (name && !name.startsWith("$") && !readSource(name))
					used.add(name);

		return [...used].map((name) => {
			const entry = this.find(name, 0);
			const fact = { label: name, isName: true };
			if (!entry)
				return {
					...fact,
					value: prompts.includes(name)
						? "Asked for when sending"
						: scripted.includes(name)
							? "Filled in by a script"
							: "Not set in this file",
				};
			const value = this.fill(entry.value, entry.line);
			const [, rest = ""] = /^\{\{([^{}]*)\}\}$/.exec(value) ?? [];
			const inner = readName(rest);
			const source = readSource(inner);
			if (source) return { ...fact, value: `Filled in from ${source}` };
			if (inner.startsWith("$"))
				return { ...fact, value: capital(describeBuiltIn(inner)) };
			return value === ""
				? { ...fact, value: "Blank" }
				: { ...fact, value, isCode: true };
		});
	}
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Says where the parts of a value come from that aren't in the file. */
function describeUses(value: string): string {
	const notes = new Set<string>();
	for (const name of findNames(value)) {
		const source = readSource(name);
		if (source) notes.add(`filled in from ${source}`);
		else if (name.startsWith("$")) notes.add(describeBuiltIn(name));
	}
	return [...notes].join(", ");
}

// Headers

const HEADERS: Record<string, string> = {
	"accept-encoding": "Allows a compressed answer",
	"accept-language": "Asks for a language",
	"cache-control": "Says whether a saved answer is fine",
	connection: "Says whether to stay connected",
	"content-length": "Size of what is sent, in bytes",
	cookie: "Sends cookies, often to stay signed in",
	host: "The site to reach",
	"idempotency-key": "Stops the same request being carried out twice",
	"if-match": "Only goes ahead if nothing has changed",
	"if-modified-since": "Only wants an answer if something changed",
	"if-none-match": "Only wants an answer if something changed",
	origin: "The site the request comes from",
	range: "Asks for only a part",
	referer: "The page the request comes from",
	"user-agent": "Says which program is asking",
	"x-correlation-id": "Helps to find this request in logs",
	"x-forwarded-for": "Address of the original sender",
	"x-request-id": "Helps to find this request in logs",
};

const isKeyName = (name: string) => /api-?_?key/i.test(name);

function describeHeader({ name, value }: Entry): string {
	const key = name.toLowerCase();
	if (key === "authorization" || key === "proxy-authorization") {
		const scheme = value.split(/\s/)[0]?.toLowerCase();
		if (scheme === "bearer") return "Signs in with a token";
		if (scheme === "basic" || scheme === "digest")
			return "Signs in with a username and password";
		return "Signs in";
	}
	if (key === "content-type") return `Says that ${nameMedia(value)} is sent`;
	if (key === "accept")
		return `Asks for ${value.split(",").map(nameMedia).join(" or ")}`;
	if (isKeyName(key)) return "Signs in with an API key";
	return Object.hasOwn(HEADERS, key) ? (HEADERS[key] ?? "") : "";
}

const item = (entry: Entry, note = ""): RequestItem => {
	const uses = describeUses(entry.value);
	return {
		name: entry.name,
		value: entry.value,
		note: [note, uses].filter(Boolean).map(capital).join(". "),
	};
};

function decode(text: string): string {
	try {
		return decodeURIComponent(text.replaceAll("+", " "));
	} catch {
		// Not encoded after all.
		return text;
	}
}

function readPairs(text: string, line: number): Entry[] {
	return text
		.split("&")
		.map((pair) => pair.trim())
		.filter(Boolean)
		.map((pair) => {
			const [name = "", ...rest] = pair.split("=");
			return {
				name: decode(name.trim()),
				value: decode(rest.join("=").trim()),
				line,
			};
		});
}

/** Splits at the first ? that isn't inside a variable. */
function splitQuery(target: string): [address: string, query: string] {
	const masked = target.replace(USES, (whole) => "x".repeat(whole.length));
	const at = masked.indexOf("?");
	return at < 0
		? [target, ""]
		: [target.slice(0, at), target.slice(at + 1).split("#", 1)[0] ?? ""];
}

// Bodies

const headerOf = ({ headers }: HttpRequest, name: string) =>
	headers.find((header) => header.name.toLowerCase() === name)?.value ?? "";

function describeBody(
	request: HttpRequest,
	type: string,
): Pick<RequestInfo, "body" | "form" | "sends"> {
	const { body, files } = request;
	const kind = nameMedia(type);
	if (body.text === "")
		return {
			sends: files.length > 0 ? `Sends the file ${files.join(", ")}` : "",
			form: [],
		};
	if (kind === "a form")
		return {
			sends: "Sends a form",
			form: readPairs(body.text.replace(/\n/g, ""), body.line).map(
				(entry) => item(entry),
			),
		};

	let language: Language = "text";
	const isGraphql =
		request.method === "GRAPHQL" ||
		/graphql/i.test(headerOf(request, "x-request-type") + type);
	if (isGraphql) language = "text";
	else if (kind === "JSON" || (!type && /^\s*[{[]/.test(body.text)))
		language = "json";
	else if (kind === "XML" || (!type && /^\s*</.test(body.text)))
		language = "xml";
	else if (kind === "YAML") language = "yaml";

	const names = { json: "JSON", xml: "XML", yaml: "YAML", toml: "TOML" };
	const name = isGraphql
		? "a GraphQL query"
		: language === "text"
			? kind || "text"
			: names[language];
	const formatted = language === "json" ? formatJson(body.text) : undefined;
	return {
		sends: `Sends ${name}`,
		form: [],
		body: {
			title: `Sent by ${request.method} on line ${formatNumber(request.line)}`,
			text: formatted?.ok ? formatted.formatted : body.text,
			language,
		},
	};
}

// Secrets

const SECRET_NAME =
	/(?:^|[-_.\s])(?:password|passwd|pwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key)$|(?:Password|Secret|Token|ApiKey|AccessKey|PrivateKey)$|^(?:clientsecret|accesstoken|apikey)$/;
const isSecretName = (name: string) =>
	SECRET_NAME.test(name) || SECRET_NAME.test(name.toLowerCase());
/** Not a real secret: a variable, or something to be replaced. */
const isPlaceholder = (value: string) =>
	value === "" ||
	/\{\{|\$\{|^[<[(*.]|^(?:x+|null|true|false|\d{1,3})$|\byour\b|your[-_]|\bexample\b|placeholder|change[-_ ]?me|\.\.\.|…/i.test(
		value,
	);

function nameSecret(name: string): string {
	if (isKeyName(name) || /key$/i.test(name)) return "key";
	if (/pass|pwd/i.test(name)) return "password";
	return /secret/i.test(name) ? "secret" : "token";
}

function findSecrets(file: HttpFile): Fix[] {
	const found = new Map<string, Fix>();
	const add = (name: string, kind: string, line: number) =>
		found.set(`${name} ${line}`, {
			name,
			text: `has a written-out ${kind} on line ${formatNumber(line)}. Anyone with this file can use it.`,
		});
	const check = ({ name, value, line }: Entry) => {
		if (isSecretName(name) && !isPlaceholder(value))
			add(name, nameSecret(name), line);
	};

	for (const entry of file.variables) check(entry);
	for (const { headers, target, body, line } of file.requests) {
		for (const header of headers) {
			const { name, value } = header;
			const key = name.toLowerCase();
			if (/^(?:proxy-)?authorization$/.test(key)) {
				const [scheme = "", ...rest] = value.split(/\s+/);
				const secret = rest.join(" ") || scheme;
				if (!isPlaceholder(value) && !isPlaceholder(secret))
					add(
						name,
						/^(?:basic|digest)$/i.test(scheme)
							? "password"
							: "token",
						header.line,
					);
			} else if (key === "cookie") {
				if (!isPlaceholder(value)) add(name, "cookie", header.line);
			} else check(header);
		}
		if (/^\w+:\/\/[^/@{}\s]+:[^/@{}\s]+@/.test(target))
			add("The address", "password", line);
		for (const pair of readPairs(splitQuery(target)[1], line)) check(pair);
		for (const [i, text] of body.text.split("\n").entries()) {
			const at = body.line + i;
			for (const [, name = "", value = ""] of text.matchAll(
				/"([^"\\]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g,
			))
				check({ name, value, line: at });
			if (/^[\w.%[\]-]+=/.test(text.trim().replace(/^&/, "")))
				for (const pair of readPairs(text, at)) check(pair);
		}
	}
	return [...found.values()];
}

// Putting it together

/** The start that most addresses share, which would only repeat itself. */
const readStart = (target: string) =>
	/^\{\{[^{}]*\}\}|^\w+:\/\/[^/?#]*/.exec(target)?.[0] ?? "";

export function explainHttp(text: string): Explanation | undefined {
	const file = readHttp(text);
	if (!file) return undefined;
	const { requests } = file;
	const variables = new Variables(file);

	const starts = new Map<string, number>();
	for (const { target, method } of requests)
		if (method !== "curl")
			starts.set(
				readStart(target),
				(starts.get(readStart(target)) ?? 0) + 1,
			);
	const [mainStart = ""] = [...starts].sort(([, a], [, b]) => b - a)[0] ?? [];

	const hosts = new Set<string>();
	const infos = requests.map((request): RequestInfo => {
		const { target, method, line, title, name } = request;
		const isCurl = method === "curl";
		const [address, query] = isCurl ? [target, ""] : splitQuery(target);
		let full = variables.fill(target, line);
		// The site can be given as a header instead.
		const host = variables.fill(headerOf(request, "host"), line);
		if (/^[/*]/.test(full) && host) full = host + full.replace(/^\*/, "");
		const site = isCurl
			? undefined
			: /^(?:\w+:\/\/)?(?:[^/?#@]*@)?([^/?#]+)/.exec(full)?.[1];
		if (site && !site.includes("{{")) hosts.add(site);

		const start = readStart(target);
		const path =
			start === mainStart
				? address.slice(start.length) || "/"
				: variables.fill(address, line).replace(/^https?:\/\//, "");
		return {
			method,
			path,
			title:
				name && title && name !== title
					? `${title}, named ${name}`
					: title || name,
			about: request.about,
			address: isCurl ? "" : full,
			query: readPairs(query, line).map((entry) => item(entry)),
			headers: request.headers.map((header) =>
				item(
					header,
					describeHeader({
						...header,
						value: variables.fill(header.value, line),
					}),
				),
			),
			...describeBody(
				request,
				variables.fill(headerOf(request, "content-type"), line),
			),
			before: request.hasScriptBefore
				? "Runs a script, which can prepare the request."
				: "",
			after: [
				request.hasScriptAfter &&
					"Runs a script, which can check the answer or save parts of it.",
				request.savesTo && `Saves the answer to ${request.savesTo}.`,
			]
				.filter(Boolean)
				.join(" "),
			isCurl,
		};
	});

	const facts = variables.list();
	const sections: Section[] = [
		glance([
			{ label: "Requests", value: formatNumber(requests.length) },
			{ label: "Variables", value: formatNumber(facts.length) },
			...basics(text),
		]),
	];
	if (facts.length > 0)
		sections.push({
			kind: "facts",
			title: "Variables",
			facts:
				facts.length > MAX_VARIABLES
					? [
							...facts.slice(0, MAX_VARIABLES),
							{
								label: "And more",
								value: formatNumber(
									facts.length - MAX_VARIABLES,
								),
							},
						]
					: facts,
		});
	const addFixes = (title: string, fixes: Fix[]) => {
		if (fixes.length > 0)
			sections.push({
				kind: "fixes",
				title,
				fixes: fixes.slice(0, MAX_LISTED),
				more: Math.max(0, fixes.length - MAX_LISTED),
			});
	};
	addFixes("Before you share this", findSecrets(file));
	addFixes("Worth fixing", findMistakes(file));

	const places = [...hosts];
	const last = places.pop() ?? "";
	const where =
		last === ""
			? ""
			: hosts.size > 3
				? ` to ${formatNumber(hosts.size)} sites`
				: ` to ${places.length > 0 ? `${places.join(", ")} and ` : ""}${last}`;
	return {
		type: "http",
		summary: `${count(requests.length, "request")}${where}.`,
		sections,
		requests: infos,
		outputs: [{ title: "Original", text, language: "text" }],
	};
}

function findMistakes(file: HttpFile): Fix[] {
	const fixes: Fix[] = [];
	for (const line of file.notHeaders)
		fixes.push({
			name: `Line ${formatNumber(line)}`,
			text: "isn't a header. Leave an empty line between the headers and what is sent.",
		});
	for (const line of file.unknown)
		fixes.push({
			name: `Line ${formatNumber(line)}`,
			text: "should start a request, but it has no address that can be read.",
		});
	const names = new Set<string>();
	for (const { name, line } of file.requests) {
		if (name && names.has(name))
			fixes.push({
				name,
				text: `is used again as a name on line ${formatNumber(line)}. Each request needs its own.`,
			});
		names.add(name);
	}
	return fixes;
}
