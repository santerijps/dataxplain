import { basics, explainMistake, glance, type Mistake } from "./describe";
import { count, formatNumber } from "./format";
import type { Explanation } from "./types";

/**
 * Checks and formats XML from its original text. Only the space between elements
 * is changed: anything inside an element that has text of its own stays as it was.
 */

interface XmlFormatted {
	ok: true;
	formatted: string;
	root: string;
	/** How many times each element is used, in order of appearance. */
	elements: Map<string, number>;
	attributes: number;
	namespaces: Set<string>;
	depth: number;
}

export type XmlResult = XmlFormatted | { ok: false; error: Mistake };

interface Token {
	kind: "open" | "close" | "empty" | "text" | "other";
	start: number;
	end: number;
	/** The tidied tag. Text and comments are copied from the source instead. */
	tag?: string;
	/** On an opening tag: its content must not be touched. */
	keep?: boolean;
	/** On an opening tag: it has nothing but space inside so far. */
	bare?: boolean;
}

const NAME = "[\\p{L}_:][\\p{L}\\p{M}\\p{N}_:.\\u00b7-]*";
const TAG_NAME = new RegExp(NAME, "uy");
const ATTRIBUTE = new RegExp(
	`(\\s+)(${NAME})\\s*=\\s*("[^"<]*"|'[^'<]*')`,
	"uy",
);
const DOCTYPE = /<!DOCTYPE\s[^[>]*(?:\[[\s\S]*?\]\s*)?>/y;
const BAD_ENTITY = /&(?!(?:#\d+|#x[\da-fA-F]+|[\p{L}_:][\p{L}\p{N}_:.-]*);)/u;
const MAX_INDENT = 100;

const matchAt = (pattern: RegExp, source: string, at: number) => {
	pattern.lastIndex = at;
	return pattern.exec(source);
};

export function formatXml(source: string): XmlResult {
	const tokens: Token[] = [];
	const open: { name: string; token: Token }[] = [];
	const elements = new Map<string, number>();
	const namespaces = new Set<string>();
	let root = "";
	let attributes = 0;
	let depth = 0;
	let i = 0;

	const fail = (
		offset: number,
		title: string,
		help: string,
		hint: string,
	): XmlResult => ({ ok: false, error: { offset, title, help, hint } });
	const checkEntities = (text: string, start: number) => {
		const bad = text.includes("&") ? BAD_ENTITY.exec(text) : null;
		return bad
			? fail(
					start + bad.index,
					"Unescaped &",
					"In XML, & starts a code such as &lt;. Write &amp; for the character itself.",
					"Write &amp; here",
				)
			: undefined;
	};

	while (i < source.length) {
		const start = i;
		const parent = open.at(-1)?.token;

		if (source.charAt(i) !== "<") {
			const next = source.indexOf("<", i);
			i = next < 0 ? source.length : next;
			const text = source.slice(start, i);
			const isBlank = /^\s*$/.test(text);
			if (!isBlank && !parent) {
				const at = start + text.search(/\S/);
				return root
					? fail(
							at,
							"Text after the end",
							"The XML is complete before this point.",
							"The XML already ended before this",
						)
					: fail(
							at,
							"Text before the start",
							"XML must start with a tag.",
							"Expected a tag here",
						);
			}
			const bad = checkEntities(text, start);
			if (bad) return bad;
			if (parent && !isBlank) parent.keep = true;
			tokens.push({ kind: "text", start, end: i });
			continue;
		}

		const special = (
			[
				["<!--", "-->", "comment"],
				["<![CDATA[", "]]>", "CDATA section"],
				["<?", "?>", "instruction"],
			] as const
		).find(([opening]) => source.startsWith(opening, i));
		if (special) {
			const [opening, closing, name] = special;
			const end = source.indexOf(closing, i + opening.length);
			if (end < 0)
				return fail(
					start,
					`Unfinished ${name}`,
					`It must end with ${closing}. The data may have been cut off when it was copied.`,
					`This ${name} is never closed`,
				);
			i = end + closing.length;
			// CDATA is text, so the element around it must stay as it is.
			if (parent && name === "CDATA section") parent.keep = true;
			if (parent) parent.bare = false;
			tokens.push({ kind: "other", start, end: i });
			continue;
		}
		const doctype = matchAt(DOCTYPE, source, i);
		if (doctype && !root) {
			i += doctype[0].length;
			tokens.push({ kind: "other", start, end: i });
			continue;
		}

		const isClosing = source.charAt(i + 1) === "/";
		const nameStart = i + (isClosing ? 2 : 1);
		const name = matchAt(TAG_NAME, source, nameStart)?.[0];
		if (!name)
			return fail(
				start,
				"Unexpected <",
				"In XML, < always starts a tag. Write &lt; for the character itself.",
				"Write &lt; here, or finish the tag",
			);
		i = nameStart + name.length;

		if (isClosing) {
			while (/\s/.test(source.charAt(i))) i++;
			const last = open.at(-1);
			if (!last)
				return fail(
					start,
					"Closing tag without a start",
					`Nothing is open that </${name}> could close.`,
					"There is no matching opening tag",
				);
			if (last.name !== name)
				return fail(
					start,
					"Mismatched tag",
					`This closes <${name}>, but <${last.name}> must be closed first.`,
					`Expected </${last.name}> here`,
				);
			if (source.charAt(i) !== ">")
				return fail(
					start,
					"Unfinished tag",
					"A closing tag must end with > right after its name.",
					"This tag isn't finished",
				);
			i++;
			open.pop();
			if (last.token.bare) last.token.keep = true;
			tokens.push({ kind: "close", start, end: i, tag: `</${name}>` });
			continue;
		}

		if (open.length === 0 && root)
			return fail(
				start,
				"Second top-level element",
				`XML can only have one element at the top, and <${root}> was the first.`,
				"Everything must be inside one element",
			);
		root ||= name;

		let tag = `<${name}`;
		let keep = false;
		const used = new Set<string>();
		for (
			let match = matchAt(ATTRIBUTE, source, i);
			match;
			match = matchAt(ATTRIBUTE, source, i)
		) {
			const [all, , attribute = "", quoted = ""] = match;
			const at = i + (match[1]?.length ?? 0);
			if (used.has(attribute))
				return fail(
					at,
					"Repeated attribute",
					`${attribute} appears twice on <${name}>.`,
					`${attribute} is already set on this tag`,
				);
			const bad = checkEntities(quoted, i + all.length - quoted.length);
			if (bad) return bad;
			used.add(attribute);
			const value = quoted.slice(1, -1);
			if (attribute === "xmlns" || attribute.startsWith("xmlns:"))
				namespaces.add(value);
			else attributes++;
			if (attribute === "xml:space" && value === "preserve") keep = true;
			tag += ` ${attribute}=${quoted}`;
			i += all.length;
		}
		while (/\s/.test(source.charAt(i))) i++;
		const isEmpty = source.startsWith("/>", i);
		if (!isEmpty && source.charAt(i) !== ">")
			return i >= source.length
				? fail(
						start,
						"Unfinished tag",
						"The data ends inside this tag. It may have been cut off when it was copied.",
						"This tag is never finished",
					)
				: fail(
						i,
						"Attribute that XML doesn't understand",
						'Attributes must look like name="value", with quotes and a space before each one.',
						'Expected name="value" here',
					);
		i += isEmpty ? 2 : 1;
		elements.set(name, (elements.get(name) ?? 0) + 1);
		depth = Math.max(depth, open.length + 1);
		if (parent) parent.bare = false;
		const token: Token = {
			kind: isEmpty ? "empty" : "open",
			start,
			end: i,
			tag: tag + (isEmpty ? "/>" : ">"),
			keep,
			bare: true,
		};
		tokens.push(token);
		if (!isEmpty) open.push({ name, token });
	}

	const unclosed = open.at(-1);
	if (unclosed)
		return fail(
			unclosed.token.start,
			"Missing closing tag",
			`<${unclosed.name}> is never closed. The data may have been cut off when it was copied.`,
			`Add </${unclosed.name}> where this ends`,
		);
	if (!root)
		return fail(
			0,
			"No elements",
			"XML needs at least one element, such as <note></note>.",
			"There is no element here",
		);
	return {
		ok: true,
		formatted: layOut(source, tokens),
		root,
		elements,
		attributes,
		namespaces,
		depth,
	};
}

function layOut(source: string, tokens: Token[]): string {
	const lines: string[] = [];
	let level = 0;
	const add = (text: string) =>
		lines.push("  ".repeat(Math.min(level, MAX_INDENT)) + text);

	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (!token || token.kind === "text") continue;
		if (token.kind === "close") level--;
		if (!token.keep || token.kind !== "open") {
			add(token.tag ?? source.slice(token.start, token.end));
			if (token.kind === "open") level++;
			continue;
		}
		// Copy the whole element untouched, up to its own closing tag.
		let inside = 1;
		while (inside > 0 && ++i < tokens.length) {
			const kind = tokens[i]?.kind;
			if (kind === "open") inside++;
			if (kind === "close") inside--;
		}
		add((token.tag ?? "") + source.slice(token.end, tokens[i]?.end));
	}
	return lines.join("\n");
}

/** Vocabularies worth naming, by their root element. */
const KNOWN: Record<string, string> = {
	svg: "An SVG image",
	rss: "An RSS feed",
	feed: "An Atom feed",
	html: "An HTML page",
	urlset: "A sitemap",
	Envelope: "A SOAP message",
	plist: "An Apple property list",
};
const MAX_ELEMENTS = 50;

export function explainXml(text: string): Explanation {
	const result = formatXml(text);
	if (!result.ok) return explainMistake("xml", "xml", text, result.error);

	const { root, elements, attributes, namespaces, depth } = result;
	const total = [...elements.values()].reduce((sum, uses) => sum + uses, 0);
	const local = root.slice(root.indexOf(":") + 1);
	const what = Object.hasOwn(KNOWN, local)
		? KNOWN[local]
		: `A document called ${root}`;
	const used = [...elements].slice(0, MAX_ELEMENTS).map(([name, uses]) => ({
		label: name,
		value: formatNumber(uses),
		isName: true,
	}));
	if (elements.size > MAX_ELEMENTS)
		used.push({
			label: "And more",
			value: formatNumber(elements.size - MAX_ELEMENTS),
			isName: false,
		});
	return {
		type: "xml",
		summary: `${what} with ${count(total, "element")}.`,
		sections: [
			glance([
				...basics(text),
				{ label: "Root element", value: root },
				{ label: "Elements", value: formatNumber(total) },
				{ label: "Attributes", value: formatNumber(attributes) },
				{ label: "Deepest nesting", value: count(depth, "level") },
				{ label: "Namespaces", value: formatNumber(namespaces.size) },
			]),
			{ kind: "facts", title: "Elements used", facts: used },
		],
		outputs: [
			{ title: "Formatted", text: result.formatted, language: "xml" },
		],
	};
}
