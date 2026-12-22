import { binaryKind, decodeBase64 } from "./base64";
import { type Detection, detect } from "./detect";
import {
	count,
	formatDuration,
	formatNumber,
	formatSize,
	formatTime,
} from "./format";
import { formatJson } from "./json";
import { type Jwt, readJwt } from "./jwt";
import {
	type DataType,
	type Explanation,
	type Fact,
	type Section,
	TYPES,
} from "./types";

export interface ExplainOptions {
	/** Skips detection when the user has picked the type. */
	type?: DataType;
	now?: number;
	timeZone?: string;
}

const MAX_NAMES = 50;

export function explain(
	source: string,
	{ type, now = Date.now(), timeZone }: ExplainOptions = {},
): Explanation {
	const text = source.replace(/^\uFEFF/, "");
	const detected: Detection = type ? { type } : detect(text);
	switch (detected.type) {
		case "json":
			return explainJson(text);
		case "jwt":
			return explainJwt(text, now, timeZone);
		case "base64":
			return explainBase64(text, now, timeZone);
		case "text":
			return explainText(text, detected.alternative);
		default:
			return explainLater(text, detected.type);
	}
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

function countLines(text: string): number {
	let lines = 1;
	for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
		lines++;
	return lines;
}

const basics = (text: string): Fact[] => [
	{ label: "Size", value: formatSize(byteLength(text)) },
	{ label: "Lines", value: formatNumber(countLines(text)) },
];

const glance = (facts: Fact[]): Section => ({
	kind: "facts",
	title: "At a glance",
	facts,
});

// JSON

function describe(value: unknown): string {
	if (value === null) return "null";
	if (Array.isArray(value)) return `list of ${formatNumber(value.length)}`;
	switch (typeof value) {
		case "object":
			return `object, ${count(Object.keys(value as object).length, "property", "properties")}`;
		case "string":
			return "text";
		case "boolean":
			return "true or false";
		default:
			return "number";
	}
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

function limitNames(facts: Fact[], total: number): Fact[] {
	return total > MAX_NAMES
		? [
				...facts,
				{ label: "And more", value: formatNumber(total - MAX_NAMES) },
			]
		: facts;
}

/** Lists what is at the top level, or what the items of a list have in common. */
function describeInside(value: unknown): Section[] {
	if (isObject(value)) {
		const entries = Object.entries(value);
		if (entries.length === 0) return [];
		const facts = entries.slice(0, MAX_NAMES).map(([name, child]) => ({
			label: name,
			value: describe(child),
			isName: true,
		}));
		return [
			{
				kind: "facts",
				title: "What's inside",
				facts: limitNames(facts, entries.length),
			},
		];
	}
	if (!Array.isArray(value) || value.length === 0) return [];

	const names = new Map<string, { kinds: Set<string>; seen: number }>();
	for (const item of value) {
		if (!isObject(item)) return [describeItems(value)];
		for (const [name, child] of Object.entries(item)) {
			let entry = names.get(name);
			if (!entry)
				names.set(name, (entry = { kinds: new Set(), seen: 0 }));
			entry.seen++;
			entry.kinds.add(
				Array.isArray(child)
					? "list"
					: isObject(child)
						? "object"
						: describe(child),
			);
		}
	}
	if (names.size === 0) return [];
	const facts = [...names]
		.slice(0, MAX_NAMES)
		.map(([name, { kinds, seen }]) => {
			// "text or null" reads better than "null or text".
			const sorted = [...kinds].filter((kind) => kind !== "null");
			if (kinds.has("null")) sorted.push("null");
			const missing =
				seen < value.length
					? `, missing in ${formatNumber(value.length - seen)}`
					: "";
			return {
				label: name,
				value: sorted.join(" or ") + missing,
				isName: true,
			};
		});
	return [
		{
			kind: "facts",
			title: "Each item has",
			facts: limitNames(facts, names.size),
		},
	];
}

function describeItems(items: unknown[]): Section {
	const kinds = new Map<string, number>();
	for (const item of items) {
		const kind = Array.isArray(item)
			? "Lists"
			: isObject(item)
				? "Objects"
				: ({ null: "Null", text: "Text", number: "Numbers" }[
						describe(item)
					] ?? "True or false");
		kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
	}
	return {
		kind: "facts",
		title: "Items",
		facts: [...kinds].map(([label, total]) => ({
			label,
			value: formatNumber(total),
		})),
	};
}

function summarise(value: unknown, properties: number): string {
	if (Array.isArray(value)) {
		if (value.length === 0) return "An empty list.";
		return value.every(isObject)
			? `A list of ${count(value.length, "object")}.`
			: `A list of ${count(value.length, "item")}.`;
	}
	if (!isObject(value)) return `A single value: ${describe(value)}.`;
	const top = Object.keys(value).length;
	if (top === 0) return "An empty object.";
	const properly = count(top, "property", "properties");
	return properties > top
		? `An object with ${properly} at the top and ${formatNumber(properties)} in total.`
		: `An object with ${properly}.`;
}

function explainJson(text: string): Explanation {
	const result = formatJson(text);
	if (!result.ok) {
		const { offset, title, help, hint } = result.error;
		const line = countLines(text.slice(0, offset));
		const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
		const place =
			offset - lineStart > 200
				? `line ${formatNumber(line)}, character ${formatNumber(offset - lineStart + 1)}`
				: `line ${formatNumber(line)}`;
		return {
			type: "json",
			summary: `But ${place} has a mistake, so it can't be read.`,
			sections: [
				{
					kind: "problem",
					title: "The problem",
					strong: `${title} on ${place}.`,
					text: help,
					excerpt: excerpt(text, offset),
				},
				glance(basics(text)),
			],
			outputs: [
				{
					title: "As pasted",
					text,
					language: "json",
					error: { line, message: hint },
				},
			],
		};
	}

	// Only used to describe the data; what's shown comes from the original text.
	const value: unknown = JSON.parse(text);
	return {
		type: "json",
		summary: summarise(value, result.properties),
		sections: [
			glance([
				...basics(text),
				{ label: "Properties", value: formatNumber(result.properties) },
				{
					label: "Deepest nesting",
					value: count(result.depth, "level"),
				},
			]),
			...describeInside(value),
		],
		outputs: [
			{ title: "Formatted", text: result.formatted, language: "json" },
		],
	};
}

function excerpt(
	text: string,
	offset: number,
): [before: string, at: string, after: string] {
	const tidy = (part: string) => part.replace(/\s+/g, " ");
	return [
		tidy(text.slice(Math.max(0, offset - 24), offset)),
		text.charAt(offset),
		tidy(text.slice(offset + 1, offset + 25)),
	];
}

// JWT

const CLAIMS: Record<string, string> = {
	iss: "Issued by",
	sub: "About",
	aud: "Meant for",
	azp: "Requested by",
	client_id: "App",
	scope: "Permissions",
	scp: "Permissions",
	roles: "Roles",
	groups: "Groups",
	name: "Name",
	preferred_username: "Username",
	email: "Email",
	email_verified: "Email verified",
	auth_time: "Signed in",
	jti: "Token ID",
	sid: "Session ID",
	nonce: "One-time value",
};
const TIME_CLAIMS = ["iat", "nbf", "exp"];

/** JWT times are in seconds. Returns milliseconds, if it is a usable time. */
function readTime(value: unknown): number | undefined {
	if (typeof value !== "number") return undefined;
	const milliseconds = value * 1000;
	return Math.abs(milliseconds) <= 8.64e15 ? milliseconds : undefined;
}

function showClaim(name: string, value: unknown): string {
	if (name === "scope" && typeof value === "string")
		return value.trim().split(/\s+/).join(", ");
	if (Array.isArray(value) && value.every((item) => typeof item === "string"))
		return value.length > 0 ? value.join(", ") : "none";
	if (typeof value === "boolean") return value ? "Yes" : "No";
	return typeof value === "string" ? value : JSON.stringify(value);
}

function explainJwt(text: string, now: number, timeZone?: string): Explanation {
	const jwt = readJwt(text);
	if (!jwt)
		return notReadable(
			"jwt",
			text,
			"Not a readable JWT.",
			"A JWT has three parts separated by dots, and the first two must be Base64 containing JSON. Encrypted tokens can't be read.",
		);

	const { summary, section } = describeLifetime(jwt, now, timeZone);
	const claims = Object.entries(jwt.claims)
		.filter(
			([name, value]) =>
				!TIME_CLAIMS.includes(name) || readTime(value) === undefined,
		)
		.map(([name, value]): Fact => {
			const known = Object.hasOwn(CLAIMS, name)
				? CLAIMS[name]
				: undefined;
			const time = name === "auth_time" ? readTime(value) : undefined;
			return {
				label: known ?? name,
				raw: known && name,
				isName: !known,
				value:
					time === undefined
						? showClaim(name, value)
						: formatTime(time, timeZone),
			};
		});

	const sections: Section[] = [section];
	if (claims.length > 0)
		sections.push({ kind: "claims", title: "Claims", facts: claims });
	sections.push(describeSignature(jwt));
	return {
		type: "jwt",
		summary,
		sections,
		outputs: [
			{ title: "Header", text: pretty(jwt.header), language: "json" },
			{ title: "Payload", text: pretty(jwt.payload), language: "json" },
		],
	};
}

function pretty(text: string): string {
	const result = formatJson(text);
	return result.ok ? result.formatted : text;
}

function describeSignature({ algorithm, keyId }: Jwt): Section {
	if (algorithm.toLowerCase() === "none")
		return {
			kind: "note",
			title: "Signature",
			strong: "Not signed.",
			text: "Anyone can write or change a token like this, so nothing in it can be trusted.",
		};
	return {
		kind: "note",
		title: "Signature",
		strong: "Not verified.",
		text: `The token says it is signed with ${algorithm}${keyId ? `, key ${keyId}` : ""}. Anyone can write a token like this, so don't trust its contents without checking the signature.`,
	};
}

function describeLifetime(
	{ claims }: Jwt,
	now: number,
	timeZone?: string,
): { summary: string; section: Section } {
	const issued = readTime(claims.iat);
	const starts = readTime(claims.nbf);
	const expires = readTime(claims.exp);
	const facts: Fact[] = [];
	const add = (label: string, time: number | undefined) => {
		if (time !== undefined)
			facts.push({ label, value: formatTime(time, timeZone) });
	};
	const isExpired = expires !== undefined && expires <= now;
	add("Issued", issued);
	if (starts !== issued) add("Valid from", starts);
	add(isExpired ? "Expired" : "Expires", expires);
	if (expires === undefined) facts.push({ label: "Expires", value: "Never" });

	let summary = "It never expires.";
	if (isExpired) summary = `It expired ${formatDuration(now - expires)} ago.`;
	else if (starts !== undefined && starts > now)
		summary = `It isn't valid yet. It starts in ${formatDuration(starts - now)}.`;
	else if (expires !== undefined)
		summary = `It expires in ${formatDuration(expires - now)}.`;

	const from = starts ?? issued;
	if (from === undefined || expires === undefined || from >= expires)
		return {
			summary,
			section: { kind: "facts", title: "Lifetime", facts },
		};

	const length = formatDuration(expires - from);
	const section: Section = isExpired
		? {
				kind: "lifetime",
				title: "Lifetime",
				filled: (expires - from) / (now - from),
				start: `Valid for ${length}`,
				end: "Now",
				facts,
			}
		: {
				kind: "lifetime",
				title: "Lifetime",
				filled: Math.max(0, (now - from) / (expires - from)),
				start:
					from > now
						? "Not started"
						: `${formatDuration(now - from)} used`,
				end: `of ${length}`,
				facts,
			};
	return { summary, section };
}

// Base64

function explainBase64(
	text: string,
	now: number,
	timeZone?: string,
): Explanation {
	const decoded = decodeBase64(text.trim());
	if (!decoded)
		return notReadable(
			"base64",
			text,
			"Not valid Base64.",
			"Base64 only uses letters, digits, + and / (or - and _), with up to two = signs at the end.",
		);

	const encoding = (contains: string): Section => ({
		kind: "facts",
		title: "Encoding",
		facts: [
			{
				label: "Encoded size",
				value: formatSize(byteLength(text.trim())),
			},
			{ label: "Decoded size", value: formatSize(decoded.bytes.length) },
			{ label: "Contains", value: contains },
		],
	});

	if (decoded.text === undefined) {
		const kind =
			binaryKind(decoded.bytes) ??
			decoded.mediaType ??
			"Unknown binary data";
		return {
			type: "base64",
			suffix: "containing binary data",
			summary: `Decoded, it is ${formatSize(decoded.bytes.length)} of data that isn't text.`,
			sections: [encoding(kind)],
			outputs: [{ title: "As pasted", text, language: "text" }],
		};
	}

	const inner = explain(decoded.text, { now, timeZone });
	const label = TYPES[inner.type];
	return {
		type: "base64",
		suffix: `containing ${label}`,
		summary: inner.summary,
		sections: [encoding(label.replace(/^a /, "")), ...inner.sections],
		outputs: inner.outputs.map((output) =>
			output.title === "Formatted" || output.title === "Text"
				? { ...output, title: "Decoded content" }
				: output,
		),
	};
}

// Everything else

function notReadable(
	type: DataType,
	text: string,
	strong: string,
	help: string,
): Explanation {
	return {
		type,
		summary: "But it can't be read as one.",
		sections: [
			{ kind: "problem", title: "The problem", strong, text: help },
			glance(basics(text)),
		],
		outputs: [{ title: "As pasted", text, language: "text" }],
	};
}

function explainText(text: string, alternative?: DataType): Explanation {
	let words = 0;
	for (const _ of text.matchAll(/\S+/g)) words++;
	let characters = 0;
	for (const _ of text) characters++;
	return {
		type: "text",
		alternative,
		summary: alternative
			? `It could be ${TYPES[alternative]}, but it reads more like ordinary text.`
			: "It doesn't match any data format.",
		sections: [
			glance([
				...basics(text),
				{ label: "Words", value: formatNumber(words) },
				{ label: "Characters", value: formatNumber(characters) },
			]),
		],
		outputs: [{ title: "Text", text, language: "text" }],
	};
}

/** Milestone 2 replaces this with real explanations for YAML, TOML, XML and CSV. */
function explainLater(text: string, type: DataType): Explanation {
	return {
		type,
		summary: `Dataxplain can recognise ${TYPES[type]}, but can't explain or format it yet.`,
		sections: [glance(basics(text))],
		outputs: [{ title: "As pasted", text, language: "text" }],
	};
}
