import { binaryKind, decodeBase64 } from "./base64";
import { explainCsv } from "./csv";
import {
	basics,
	byteLength,
	describeConversion,
	describeInside,
	explainMistake,
	glance,
	shapeFacts,
	summarise,
} from "./describe";
import { type Detection, detect } from "./detect";
import { formatDuration, formatNumber, formatSize, formatTime } from "./format";
import { formatJson } from "./json";
import { type Jwt, readJwt } from "./jwt";
import {
	type DataType,
	type Explanation,
	type Fact,
	type Section,
	TYPES,
} from "./types";
import { explainXml } from "./xml";

export interface ExplainOptions {
	/** Skips detection when the user has picked the type. */
	type?: DataType;
	now?: number;
	timeZone?: string;
}

export async function explain(
	source: string,
	{ type, now = Date.now(), timeZone }: ExplainOptions = {},
): Promise<Explanation> {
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
		// These readers are only downloaded when they are needed.
		case "yaml":
			return (await import("./yaml")).explainYaml(text);
		case "toml":
			return (await import("./toml")).explainToml(text);
		case "xml":
			return explainXml(text);
		case "csv":
			return explainCsv(text);
	}
}

function explainJson(text: string): Explanation {
	const result = formatJson(text);
	if (!result.ok) return explainMistake("json", "json", text, result.error);

	// Only used to describe the data; what's shown comes from the original text.
	const value: unknown = JSON.parse(text);
	return {
		type: "json",
		summary: summarise(value, result.properties),
		sections: [
			glance([
				...basics(text),
				...shapeFacts(result.properties, result.depth),
			]),
			...describeInside(value),
		],
		conversion: describeConversion("json", value),
		outputs: [
			{ title: "Formatted", text: result.formatted, language: "json" },
		],
	};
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

async function explainBase64(
	text: string,
	now: number,
	timeZone?: string,
): Promise<Explanation> {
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

	const inner = await explain(decoded.text, { now, timeZone });
	const label = TYPES[inner.type];
	return {
		type: "base64",
		suffix: `containing ${label}`,
		conversion: inner.conversion && {
			source: decoded.text,
			...inner.conversion,
		},
		summary: inner.summary,
		sections: [encoding(label.replace(/^a /, "")), ...inner.sections],
		outputs: inner.outputs.map((output) =>
			["Formatted", "Content", "Text"].includes(output.title)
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
			? `It could be ${TYPES[alternative]}, but not clearly enough to be sure.`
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
