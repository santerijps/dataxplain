export interface Decoded {
	bytes: Uint8Array<ArrayBuffer>;
	/** The decoded text, or undefined when the content is binary. */
	text?: string;
	/** From a data: address, such as "image/png". */
	mediaType?: string;
}

const DATA_URL = /^data:([\w.+-]+\/[\w.+-]+)?(?:;[\w-]+=[^;,]*)*;base64,/i;
// Control characters other than tab, line feed and carriage return.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const SIGNATURES: [name: string, bytes: number[]][] = [
	["PNG image", [0x89, 0x50, 0x4e, 0x47]],
	["JPEG image", [0xff, 0xd8, 0xff]],
	["GIF image", [0x47, 0x49, 0x46, 0x38]],
	["PDF document", [0x25, 0x50, 0x44, 0x46]],
	["ZIP archive", [0x50, 0x4b, 0x03, 0x04]],
	["Gzip archive", [0x1f, 0x8b]],
];

export function bytesToText(bytes: Uint8Array): string | undefined {
	try {
		const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
		return CONTROL.test(text) ? undefined : text;
	} catch {
		return undefined;
	}
}

export function binaryKind(bytes: Uint8Array): string | undefined {
	return SIGNATURES.find(([, start]) =>
		start.every((byte, i) => bytes[i] === byte),
	)?.[0];
}

/** Decodes standard and URL-safe Base64, or returns undefined if it is neither. */
export function decodeBase64(source: string): Decoded | undefined {
	const prefix = DATA_URL.exec(source);
	const body = source
		.slice(prefix?.[0].length ?? 0)
		.replace(/\s+/g, "")
		.replaceAll("-", "+")
		.replaceAll("_", "/");
	if (body === "") return undefined;
	let binary: string;
	try {
		binary = atob(body);
	} catch {
		return undefined;
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return { bytes, text: bytesToText(bytes), mediaType: prefix?.[1] };
}

/** Strict on purpose: plenty of ordinary words and IDs are valid Base64. */
export function looksLikeBase64(source: string): boolean {
	if (DATA_URL.test(source)) return decodeBase64(source) !== undefined;
	// Line breaks are fine, but only between long, even lines.
	const [first = "", ...rest] = source.split(/\r?\n/);
	if (rest.length > 0 && first.length < 40) return false;
	if (rest.slice(0, -1).some((line) => line.length !== first.length))
		return false;
	const body = source.replace(/[\r\n]+/g, "");
	if (body.length < 8 || !/^[\w+/-]+={0,2}$/.test(body)) return false;

	const decoded = decodeBase64(body);
	if (!decoded) return false;
	const isPadded = body.endsWith("=") && body.length % 4 === 0;
	if (binaryKind(decoded.bytes)) return body.length >= 16;
	if (decoded.text !== undefined) {
		const isAscii = /^[\t\n\r -~]*$/.test(decoded.text);
		return isPadded || body.length >= 40 || (body.length >= 12 && isAscii);
	}
	// Binary with no known signature, such as a key.
	return (
		isPadded &&
		body.length >= 16 &&
		/[a-z]/.test(body) &&
		/[A-Z]/.test(body) &&
		/\d/.test(body)
	);
}
