import { decodeBase64 } from "./base64";

export interface Jwt {
	/** The header, payload and signature, still encoded. */
	parts: string[];
	/** The original JSON text of each part. */
	header: string;
	payload: string;
	algorithm: string;
	keyId?: string;
	claims: Record<string, unknown>;
}

const PARTS = /^([\w-]+)\.([\w-]+)\.([\w-]*)$/;

function parseObject(text: string): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(text);
		return value !== null &&
			typeof value === "object" &&
			!Array.isArray(value)
			? (value as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

/** Reads a signed token, with or without the "Authorization: Bearer" around it. */
export function readJwt(source: string): Jwt | undefined {
	// Tokens are small. This also keeps the pattern off huge pastes.
	if (source.length > 100_000) return undefined;
	const token = source
		.trim()
		.replace(/^(?:authorization:\s*)?bearer\s+/i, "")
		.replace(/^(["'])(.*)\1$/, "$2");
	const [, first, second, signature = ""] = PARTS.exec(token) ?? [];
	if (!first || !second) return undefined;
	const header = decodeBase64(first)?.text;
	const payload = decodeBase64(second)?.text;
	if (header === undefined || payload === undefined) return undefined;
	const fields = parseObject(header);
	const claims = parseObject(payload);
	if (!claims || typeof fields?.alg !== "string") return undefined;
	return {
		parts: [first, second, signature],
		header,
		payload,
		algorithm: fields.alg,
		keyId: typeof fields.kid === "string" ? fields.kid : undefined,
		claims,
	};
}
