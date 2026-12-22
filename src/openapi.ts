import { basics, countLines, glance, isObject } from "./describe";
import { count, formatNumber } from "./format";
import type {
	Api,
	ApiAnswer,
	ApiBody,
	ApiEndpoint,
	ApiField,
	ApiTypePart,
	Explanation,
	Fact,
	Fix,
	Section,
} from "./types";

type Thing = Record<string, unknown>;

const METHODS = "get post put patch delete head options trace query".split(" ");
/** References inside YAML can repeat data endlessly, so stop at some point. */
const MAX_FIELDS = 400_000;
const MAX_DEPTH = 24;
const MAX_LISTED = 10;
const MAX_CHOICES = 8;
const MAX_NOTE = 300;

const asThing = (value: unknown): Thing => (isObject(value) ? value : {});
const asList = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [];
const asText = (value: unknown): string =>
	typeof value === "string" || typeof value === "number" ? `${value}` : "";
const own = (thing: Thing, name: string): unknown =>
	Object.hasOwn(thing, name) ? thing[name] : undefined;

/** Descriptions are written in Markdown or HTML, which would only get in the way. */
function plain(value: unknown): string {
	const text = asText(value)
		.slice(0, MAX_NOTE * 10)
		.replace(/<\/?[a-z][^<>]*>/gi, " ")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\*\*|__|`|^#+\s/gm, "")
		.replace(/\*(\S[^*\n]*)\*/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
	return text.length > MAX_NOTE
		? `${text.slice(0, MAX_NOTE).replace(/\s\S*$/, "")} …`
		: text;
}

/** "EUR, SEK or NOK" */
function choices(values: unknown[]): string {
	const names = values
		.slice(0, MAX_CHOICES)
		.map((value) =>
			typeof value === "string" && value !== ""
				? value
				: JSON.stringify(value),
		);
	if (values.length > MAX_CHOICES)
		names.push(`${formatNumber(values.length - MAX_CHOICES)} more`);
	const last = names.pop() ?? "";
	return names.length > 0 ? `${names.join(", ")} or ${last}` : last;
}

const MEDIA: Record<string, string> = {
	"*/*": "any format",
	"application/x-www-form-urlencoded": "a form",
	"application/octet-stream": "a file",
	"multipart/form-data": "a form with files",
	"text/csv": "CSV",
	"text/html": "HTML",
	"text/plain": "plain text",
};

function nameMedia(media: string): string {
	const [type = ""] = media.toLowerCase().split(";");
	if (Object.hasOwn(MEDIA, type)) return MEDIA[type] ?? media;
	if (/[/+]json$/.test(type)) return "JSON";
	if (/[/+]xml$/.test(type)) return "XML";
	if (/[/+]yaml$/.test(type)) return "YAML";
	return media;
}

const STATUSES: Record<string, string> = {
	200: "OK",
	201: "Created",
	202: "Accepted",
	204: "No content",
	206: "Partial content",
	301: "Moved permanently",
	302: "Found",
	303: "See other",
	304: "Not modified",
	307: "Temporary redirect",
	308: "Permanent redirect",
	400: "Bad request",
	401: "Not signed in",
	402: "Payment required",
	403: "Not allowed",
	404: "Not found",
	405: "Method not allowed",
	406: "Not acceptable",
	409: "Conflict",
	410: "Gone",
	412: "Precondition failed",
	413: "Too large",
	415: "Unsupported format",
	422: "Unprocessable",
	429: "Too many requests",
	500: "Server error",
	501: "Not implemented",
	502: "Bad gateway",
	503: "Unavailable",
	504: "Gateway timeout",
	default: "Anything else",
};

const PLACES: Record<string, string> = {
	path: "in the path",
	query: "in the query",
	querystring: "in the query",
	header: "in a header",
	cookie: "in a cookie",
};

/** Turns the parts of one document into what the page shows. */
class ApiReader {
	readonly types: Api["types"] = new Map();
	private readonly waiting: string[] = [];
	private readonly fieldCounts = new Map<string, number>();
	private budget = MAX_FIELDS;

	constructor(private readonly root: Thing) {}

	/** Finds what "#/components/schemas/Order" points to. */
	find(reference: string): unknown {
		if (!reference.startsWith("#/")) return undefined;
		let value: unknown = this.root;
		for (const step of reference.slice(2).split("/")) {
			const name = decode(step);
			if (Array.isArray(value)) value = value[Number(name)];
			else if (isObject(value)) value = own(value, name);
			else return undefined;
		}
		return value;
	}

	/** Follows references until something real, or nothing, is found. */
	resolve(value: unknown): Thing {
		let thing = asThing(value);
		for (let i = 0; i < MAX_DEPTH; i++) {
			const reference = own(thing, "$ref");
			if (typeof reference !== "string") return thing;
			thing = asThing(this.find(reference));
		}
		return {};
	}

	/** The fields of an object, including those it takes over from others. */
	private collect(
		value: unknown,
		found = new Map<string, unknown>(),
		required = new Set<string>(),
		seen = new Set<Thing>(),
	) {
		const schema = this.resolve(value);
		if (seen.has(schema)) return { found, required };
		seen.add(schema);
		for (const part of asList(schema.allOf))
			this.collect(part, found, required, seen);
		for (const [name, child] of Object.entries(asThing(schema.properties)))
			found.set(name, child);
		for (const name of asList(schema.required)) required.add(asText(name));
		return { found, required };
	}

	private hasFields(reference: string): boolean {
		let size = this.fieldCounts.get(reference);
		if (size === undefined) {
			size = this.collect({ $ref: reference }).found.size;
			this.fieldCounts.set(reference, size);
		}
		return size > 0;
	}

	fields(value: unknown, depth = 0): ApiField[] {
		const { found, required } = this.collect(value);
		const fields: ApiField[] = [];
		for (const [name, child] of found) {
			if (this.budget-- <= 0) break;
			fields.push({
				name,
				type: this.describe(child, depth + 1),
				note: this.note(child, required.has(name)),
			});
		}
		return fields;
	}

	/** Reads the named types that were mentioned, and those they mention. */
	readTypes() {
		for (
			let next = this.waiting.pop();
			next !== undefined;
			next = this.waiting.pop()
		)
			this.types.set(next, this.fields({ $ref: next }));
	}

	describe(value: unknown, depth = 0): ApiTypePart[] {
		const parts = this.describeParts(value, depth);
		const schema = this.resolve(value);
		const isNullable =
			schema.nullable === true || schema["x-nullable"] === true;
		if (isNullable && !parts.some(({ text }) => /\bnull$/.test(text)))
			parts.push({ text: " or null" });
		return parts;
	}

	private describeParts(value: unknown, depth: number): ApiTypePart[] {
		if (!isObject(value) || depth > MAX_DEPTH)
			return [{ text: "anything" }];
		const reference = own(value, "$ref");
		if (typeof reference === "string") {
			const name = lastStep(reference);
			if (this.hasFields(reference)) {
				if (!this.types.has(reference)) {
					this.types.set(reference, []);
					this.waiting.push(reference);
				}
				return [{ text: name, reference }];
			}
			const target = this.find(reference);
			return isObject(target)
				? this.describe(target, depth + 1)
				: [{ text: name }];
		}

		if (value.const !== undefined)
			return [{ text: choices([value.const]) }];
		if (Array.isArray(value.enum) && value.enum.length > 0)
			return [{ text: choices(value.enum) }];
		for (const options of [value.oneOf, value.anyOf])
			if (Array.isArray(options) && options.length > 0)
				return this.join(options, depth);
		if (Array.isArray(value.allOf)) {
			const [first] = value.allOf;
			if (value.allOf.length === 1 && !isObject(value.properties))
				return this.describe(first, depth + 1);
		}
		if (Array.isArray(value.type))
			return this.join(
				value.type.map((type: unknown) => ({ ...value, type })),
				depth,
			);

		const { type, format } = value;
		if (type === "array" || (type === undefined && value.items))
			return [
				{ text: "list of " },
				...(value.items
					? this.describe(value.items, depth + 1)
					: [{ text: "anything" }]),
			];
		if (type === undefined || type === "object") {
			const fields = this.fields(value, depth);
			if (fields.length > 0) return [{ text: "object", fields }];
			const [first] = asList(value.allOf);
			if (first) return this.describe(first, depth + 1);
			if (isObject(value.additionalProperties))
				return [
					{ text: "object, each value: " },
					...this.describe(value.additionalProperties, depth + 1),
				];
			return [{ text: type === "object" ? "object" : "anything" }];
		}
		if (type === "string" && format === "binary") return [{ text: "file" }];
		const names: Record<string, string> = {
			string: "text",
			integer: "whole number",
			number: "number",
			boolean: "true or false",
			null: "null",
			file: "file",
		};
		const name = names[asText(type)] ?? (asText(type) || "anything");
		const isUseful = typeof format === "string" && type === "string";
		return [{ text: isUseful ? `${name} (${format})` : name }];
	}

	private join(options: unknown[], depth: number): ApiTypePart[] {
		const parts: ApiTypePart[] = [];
		const seen = new Set<string>();
		// "text or null" reads better than "null or text".
		const isNull = (option: unknown) => asThing(option).type === "null";
		const sorted = [
			...options.filter((option) => !isNull(option)),
			...options.filter(isNull),
		];
		for (const option of sorted) {
			const described = this.describe(option, depth + 1);
			const text = described.map((part) => part.text).join("");
			if (text !== "object" && seen.has(text)) continue;
			seen.add(text);
			if (parts.length > 0) parts.push({ text: " or " });
			parts.push(...described);
		}
		return parts;
	}

	/** Whether it is required, its limits, and what the author wrote about it. */
	note(value: unknown, isRequired: boolean, description?: unknown): string {
		const schema = this.resolve(value);
		const facts = [isRequired ? "Required" : "Optional"];
		const addRange = (low: unknown, high: unknown, unit = "") => {
			const min = typeof low === "number" ? low : undefined;
			const max = typeof high === "number" ? high : undefined;
			if (min !== undefined && max !== undefined)
				facts.push(
					min === max
						? `exactly ${min}${unit}`
						: `${min} to ${max}${unit}`,
				);
			else if (max !== undefined) facts.push(`at most ${max}${unit}`);
			else if (min !== undefined && !(min === 0 && unit))
				facts.push(`at least ${min}${unit}`);
		};
		addRange(schema.minItems, schema.maxItems, " items");
		addRange(schema.minLength, schema.maxLength, " characters");
		addRange(schema.minimum, schema.maximum);
		if (typeof schema.exclusiveMinimum === "number")
			facts.push(`more than ${schema.exclusiveMinimum}`);
		if (typeof schema.exclusiveMaximum === "number")
			facts.push(`less than ${schema.exclusiveMaximum}`);
		const fallback = schema.default;
		if (fallback !== undefined && fallback !== null && !isObject(fallback))
			facts.push(`${choices([fallback])} if left out`);
		if (schema.readOnly === true) facts.push("only in answers");
		if (schema.writeOnly === true) facts.push("only when sending");
		if (schema.deprecated === true) facts.push("outdated");
		const written = plain(
			description ?? asThing(value).description ?? schema.description,
		);
		return facts.join(", ") + (written && `. ${written}`);
	}

	parameters(list: Thing[]): ApiField[] {
		return list.map((parameter) => {
			// Before version 3, the type was part of the parameter itself.
			const schema =
				parameter.schema ??
				asThing(Object.values(asThing(parameter.content))[0]).schema ??
				parameter;
			const place = PLACES[asText(parameter.in)];
			const type = this.describe(schema);
			if (place) type.push({ text: `, ${place}` });
			const note = this.note(
				schema,
				parameter.required === true,
				parameter.description ?? asThing(schema).description ?? "",
			);
			return {
				name: asText(parameter.name),
				type,
				note:
					parameter.deprecated === true
						? note.replace(/^\w+/, "$&, outdated")
						: note,
			};
		});
	}

	/** Formats that hold the same data are listed together. */
	bodies(content: unknown): ApiBody[] {
		const bodies = new Map<string, ApiBody>();
		for (const [media, details] of Object.entries(asThing(content))) {
			const type = this.describe(asThing(details).schema);
			const key = JSON.stringify(type);
			const known = bodies.get(key);
			const name = nameMedia(media);
			if (!known) bodies.set(key, { type, formats: [name] });
			else if (!known.formats.includes(name)) known.formats.push(name);
		}
		return [...bodies.values()];
	}

	answers(responses: unknown, produces: unknown): ApiAnswer[] {
		return Object.entries(asThing(responses))
			.filter(([code]) => !code.startsWith("x-"))
			.map(([code, value]) => {
				const response = this.resolve(value);
				// Before version 3, there was one type for every format.
				const content = response.schema
					? oldContent(response.schema, produces)
					: response.content;
				const [body] = this.bodies(content);
				return {
					code: code === "default" ? "" : code,
					name:
						STATUSES[code] ??
						(/^\dxx$/i.test(code) ? "Any of these" : ""),
					type: body?.type ?? [],
					note: plain(response.description),
				};
			});
	}
}

function decode(step: string): string {
	let name = step;
	try {
		name = decodeURIComponent(step);
	} catch {
		// A percent sign that isn't part of a code is just a percent sign.
	}
	return name.replaceAll("~1", "/").replaceAll("~0", "~");
}

/** A reference to another file or site, which is never opened. */
function pointsElsewhere(value: unknown): string {
	const reference = asText(asThing(value).$ref);
	return reference.startsWith("#") ? "" : reference;
}

const lastStep = (reference: string) =>
	decode(reference.split(/[/#]/).filter(Boolean).at(-1) ?? reference);

const oldContent = (schema: unknown, media: unknown): Thing =>
	Object.fromEntries(
		(asList(media).length > 0 ? asList(media) : ["application/json"]).map(
			(name) => [asText(name), { schema }],
		),
	);

// Signing in

function nameSignIn(scheme: Thing): string {
	const type = asText(scheme.type);
	if (type === "http" || type === "basic") {
		const name = asText(scheme.scheme).toLowerCase();
		if (type === "basic" || name === "basic")
			return "Username and password";
		return name === "bearer" ? "Bearer token" : `HTTP ${name}`;
	}
	if (type === "apiKey") {
		const place = PLACES[asText(scheme.in)] ?? "";
		return `API key ${place} (${asText(scheme.name)})`;
	}
	if (type === "oauth2") return "OAuth 2.0";
	if (type === "openIdConnect") return "OpenID Connect";
	return type === "mutualTLS" ? "Client certificate" : type;
}

/** Each option in words. An empty one means that signing in isn't needed. */
function readSignIn(security: unknown, schemes: Thing): string[] {
	return asList(security).map((option) =>
		Object.keys(asThing(option))
			.map((name) =>
				isObject(own(schemes, name))
					? nameSignIn(asThing(own(schemes, name)))
					: name,
			)
			.join(" and "),
	);
}

function describeSignIn(options: string[], hasSchemes: boolean): string {
	const needed = [...new Set(options.filter(Boolean))].join(" or ");
	if (needed === "") return hasSchemes ? "No sign-in needed." : "";
	return options.includes("")
		? `Signing in is optional: ${needed}.`
		: `Needs a sign-in: ${needed}.`;
}

// Things that are certainly wrong

/** Whatever is inside these is an example of data, where anything goes. */
const DATA = /^(?:examples?|default|enum|const|x-.*)$/;
/** These hold names chosen by the author, which could be any of the above. */
const NAMED =
	/^(?:properties|patternProperties|schemas|definitions|\$defs|responses|parameters|requestBodies|headers|paths)$/;

/** Every reference in the document that should lead somewhere. */
function findReferences(root: Thing): Set<string> {
	const references = new Set<string>();
	const seen = new Set<object>();
	const waiting: [value: unknown, isNamed: boolean][] = [[root, false]];
	for (let next = waiting.pop(); next; next = waiting.pop()) {
		const [value, isNamed] = next;
		if (value === null || typeof value !== "object" || seen.has(value))
			continue;
		seen.add(value);
		if (Array.isArray(value)) {
			for (const child of value) waiting.push([child, false]);
			continue;
		}
		const thing = value as Thing;
		// Its references start from somewhere else.
		if (typeof thing.$id === "string") continue;
		for (const [name, child] of Object.entries(thing)) {
			if (isNamed) waiting.push([child, false]);
			else if (name === "$ref" && typeof child === "string")
				references.add(child);
			else if (!DATA.test(name)) waiting.push([child, NAMED.test(name)]);
		}
	}
	return references;
}

function findLine(shown: string, text: string): string {
	const at = shown.indexOf(text);
	return at < 0 ? "" : ` on line ${formatNumber(countLines(shown, at))}`;
}

// Putting it together

export function explainApi(
	root: Thing,
	plainExplanation: Explanation,
	text: string,
): Explanation {
	const reader = new ApiReader(root);
	const [original] = plainExplanation.outputs;
	const shown = original?.text ?? text;
	const isOld = root.swagger !== undefined;
	const components = isOld ? root : asThing(root.components);
	const schemes = asThing(
		isOld ? root.securityDefinitions : components.securitySchemes,
	);
	const hasSchemes = Object.keys(schemes).length > 0;
	const fixes: Fix[] = [];
	const signIns = new Map<string, number>();
	const groups = new Map<string, ApiEndpoint[]>();
	const tags = asList(root.tags).map((tag) => asText(asThing(tag).name));
	const operationIds = new Set<string>();
	for (const tag of tags) groups.set(tag, []);
	let endpoints = 0;
	let webhooks = 0;

	const readOperation = (
		method: string,
		path: string,
		item: Thing,
		operation: Thing,
		isWebhook: boolean,
	) => {
		const known = new Map<string, Thing>();
		let isComplete = !pointsElsewhere(item) && !pointsElsewhere(operation);
		for (const value of [
			...asList(item.parameters),
			...asList(operation.parameters),
		]) {
			if (pointsElsewhere(value)) isComplete = false;
			const parameter = reader.resolve(value);
			known.set(`${parameter.in} ${parameter.name}`, parameter);
		}
		const parameters = [...known.values()].filter(({ name }) => name);
		const inBody = parameters.find((parameter) => parameter.in === "body");
		const inForm = parameters.filter(
			({ in: place }) => place === "formData",
		);
		const consumes = operation.consumes ?? root.consumes;
		const request = reader.resolve(operation.requestBody);

		const send = inBody
			? reader.bodies(oldContent(inBody.schema, consumes))
			: reader.bodies(request.content);
		if (inForm.length > 0)
			send.push({
				type: [{ text: "object", fields: reader.parameters(inForm) }],
				formats: [
					inForm.some(({ type }) => type === "file")
						? "a form with files"
						: "a form",
				],
			});

		const options = readSignIn(
			operation.security ?? root.security,
			schemes,
		);
		if (hasSchemes && !isWebhook) {
			const labels = new Set(options.map((option) => option || "None"));
			if (labels.size === 0) labels.add("None");
			for (const label of labels)
				signIns.set(label, (signIns.get(label) ?? 0) + 1);
		}

		const place = `${method} ${path}`;
		if (!isWebhook && isComplete)
			for (const [, name = ""] of path.matchAll(/\{([^{}]+)\}/g))
				if (!known.has(`path ${name}`))
					fixes.push({
						name: place,
						text: `has {${name}} in its path, but no parameter with that name.`,
					});
		const id = asText(operation.operationId);
		if (id && operationIds.has(id))
			fixes.push({
				name: id,
				text: "is the ID of more than one endpoint. Each needs its own.",
			});
		operationIds.add(id);

		const elsewhere = pointsElsewhere(operation);
		const about = plain(operation.description);
		const title = plain(operation.summary);
		const [firstSentence = ""] = about.split(/(?<=\.)\s/);
		const group = isWebhook
			? "Webhooks"
			: asText(asList(operation.tags)[0]) || "Other";
		const members = groups.get(group) ?? [];
		groups.set(group, members);
		members.push({
			method,
			path,
			title:
				title ||
				firstSentence ||
				id ||
				(elsewhere && `Described in ${elsewhere}`),
			about: about === (title || firstSentence) ? "" : about,
			isOutdated: operation.deprecated === true,
			signIn: isWebhook ? "" : describeSignIn(options, hasSchemes),
			parameters: reader.parameters(
				parameters.filter(
					({ in: at }) => at !== "body" && at !== "formData",
				),
			),
			send,
			answers: reader.answers(
				operation.responses,
				operation.produces ?? root.produces,
			),
		});
		if (isWebhook) webhooks++;
		else endpoints++;
	};
	const readPaths = (paths: unknown, isWebhook: boolean) => {
		for (const [path, value] of Object.entries(asThing(paths))) {
			if (path.startsWith("x-")) continue;
			const item = reader.resolve(value);
			for (const method of METHODS)
				if (isObject(own(item, method)))
					readOperation(
						method.toUpperCase(),
						path,
						item,
						pointsElsewhere(item[method])
							? asThing(item[method])
							: reader.resolve(item[method]),
						isWebhook,
					);
		}
	};
	readPaths(root.paths, false);
	readPaths(root.webhooks, true);
	reader.readTypes();

	const elsewhere = new Set<string>();
	for (const reference of findReferences(root)) {
		if (!reference.startsWith("#")) {
			elsewhere.add(reference.split("#", 1)[0] ?? reference);
		} else if (
			reference.startsWith("#/") &&
			reader.find(reference) === undefined
		) {
			fixes.push({
				name: lastStep(reference),
				text: `is used${findLine(shown, reference)}, but isn't defined anywhere.`,
			});
		}
	}
	const usedSchemes = new Set<string>();
	const operations = [root, ...Object.values(asThing(root.paths))].flatMap(
		(item) => [
			asThing(item),
			...METHODS.map((method) => asThing(own(asThing(item), method))),
		],
	);
	for (const { security } of operations)
		for (const option of asList(security))
			for (const name of Object.keys(asThing(option)))
				usedSchemes.add(name);
	for (const name of usedSchemes)
		if (!isObject(own(schemes, name)))
			fixes.push({
				name,
				text: "is used as a way to sign in, but isn't defined anywhere.",
			});

	const filled = [...groups]
		.filter(([, members]) => members.length > 0)
		.map(([name, members]) => ({ name, endpoints: members }));
	const info = asThing(root.info);
	const language = plainExplanation.type === "json" ? "JSON" : "YAML";
	const version = asText(root.swagger ?? root.openapi)
		.split(".")
		.slice(0, 2)
		.join(".");
	const dataTypes = asThing(isOld ? root.definitions : components.schemas);
	const facts: Fact[] = [
		{ label: "API version", value: asText(info.version) || "Not given" },
		{ label: "Endpoints", value: formatNumber(endpoints) },
	];
	if (webhooks > 0)
		facts.push({ label: "Webhooks", value: formatNumber(webhooks) });
	facts.push(
		{
			label: "Data types",
			value: formatNumber(Object.keys(dataTypes).length),
		},
		{
			label: "Written in",
			value: `${language}, ${isOld ? "Swagger 2.0" : `OpenAPI ${version}`}`,
		},
		...basics(text),
	);

	const sections: Section[] = [glance(facts)];
	const addresses = readAddresses(root, isOld);
	if (addresses.length > 0)
		sections.push({ kind: "facts", title: "Addresses", facts: addresses });
	if (signIns.size > 0)
		sections.push({
			kind: "facts",
			title: "Signing in",
			facts: [...signIns]
				.sort(([a], [b]) => Number(a === "None") - Number(b === "None"))
				.map(([label, total]) => ({
					label,
					value: count(total, "endpoint"),
				})),
		});
	if (fixes.length > 0)
		sections.push({
			kind: "fixes",
			title: "Worth fixing",
			fixes: fixes.slice(0, MAX_LISTED),
			more: Math.max(0, fixes.length - MAX_LISTED),
		});
	if (elsewhere.size > 0)
		sections.push({
			kind: "fixes",
			title: "Defined elsewhere",
			fixes: [...elsewhere].slice(0, MAX_LISTED).map((name) => ({
				name,
				text: "is needed for the full picture, but isn't opened.",
			})),
			more: Math.max(0, elsewhere.size - MAX_LISTED),
		});

	return {
		...plainExplanation,
		type: "openapi",
		summary: summarise(
			plain(info.title) || "An API",
			endpoints,
			webhooks,
			filled,
		),
		sections,
		api: { groups: filled, types: reader.types },
	};
}

function summarise(
	title: string,
	endpoints: number,
	webhooks: number,
	groups: Api["groups"],
): string {
	const names = groups
		.map(({ name }) => name)
		.filter((name) => name !== "Other" && name !== "Webhooks");
	const isShort =
		!groups.some(({ name }) => name === "Other") &&
		names.length > 0 &&
		names.length < 5 &&
		names.join("").length < 80;
	const last = names.at(-1) ?? "";
	const about = !isShort
		? names.length > 0
			? ` in ${count(groups.filter(({ name }) => name !== "Webhooks").length, "group")}`
			: ""
		: ` for ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${last}` : last}`;
	const parts = [];
	if (endpoints > 0 || webhooks === 0)
		parts.push(count(endpoints, "endpoint") + about);
	if (webhooks > 0) parts.push(count(webhooks, "webhook"));
	return `${title}: ${parts.join(", and ")}.`;
}

function readAddresses(root: Thing, isOld: boolean): Fact[] {
	const addresses: { address: string; about: string }[] = [];
	if (isOld) {
		const host = asText(root.host);
		const path = asText(root.basePath);
		if (!host && !path) return [];
		const schemes = asList(root.schemes).map(asText);
		if (host && schemes.length > 0)
			for (const scheme of schemes)
				addresses.push({
					address: `${scheme}://${host}${path}`,
					about: "",
				});
		else addresses.push({ address: host + path, about: "" });
	} else {
		for (const server of asList(root.servers).map(asThing)) {
			const variables = asThing(server.variables);
			addresses.push({
				address: asText(server.url).replace(
					/\{([^{}]+)\}/g,
					(whole, name: string) =>
						asText(asThing(own(variables, name)).default) || whole,
				),
				about: plain(server.description),
			});
		}
	}
	return addresses.slice(0, MAX_LISTED).map(({ address, about }, i) => ({
		label:
			about && about.length <= 40
				? about
				: addresses.length > 1
					? `Address ${i + 1}`
					: "Address",
		value: address,
		isCode: true,
	}));
}
