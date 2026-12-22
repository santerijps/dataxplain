import type { ComponentChildren } from "preact";

const TOKENS =
	/("(?:\\.|[^"\\])*"?)(\s*:)?|(-?\d[\d.eE+-]*|\b(?:true|false|null)\b)|([{}[\],:]+)/g;

/** Works on one line at a time, because text in JSON never spans lines. */
export function highlightJson(line: string): ComponentChildren[] {
	const parts: ComponentChildren[] = [];
	let end = 0;
	for (const match of line.matchAll(TOKENS)) {
		const [all, text, colon, literal, punctuation] = match;
		if (match.index > end) parts.push(line.slice(end, match.index));
		if (text)
			parts.push(<span class={colon ? "name" : "text"}>{text}</span>);
		if (literal) parts.push(<span class="literal">{literal}</span>);
		if (colon ?? punctuation)
			parts.push(<span class="mark">{colon ?? punctuation}</span>);
		end = match.index + all.length;
	}
	parts.push(line.slice(end));
	return parts;
}
