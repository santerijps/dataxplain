import { describe, expect, test } from "bun:test";
import { formatXml } from "../src/xml";

const format = (source: string) => {
	const result = formatXml(source);
	if (!result.ok) throw new Error(result.error.title);
	return result.formatted;
};

describe("formatXml", () => {
	test("puts each element on its own line", () => {
		expect(
			format(
				"<?xml version='1.0'?><!-- hi --><a><b  x = '1'\n y=\"2\" /><c>text</c></a>",
			),
		).toBe(
			"<?xml version='1.0'?>\n<!-- hi -->\n<a>\n  <b x='1' y=\"2\"/>\n  <c>text</c>\n</a>",
		);
	});

	test.each([
		"<p>One <b>two</b> three</p>",
		"<a> </a>",
		"<a></a>",
		'<a xml:space="preserve"> <b/> </a>',
		"<a><![CDATA[ <x> & ]]></a>",
		"<a>\n  text\n  <b> <c/> </b>\n</a>",
	])("leaves the content of %j alone", (source) => {
		expect(format(source)).toBe(source);
	});

	test("gives the same result when run twice", () => {
		const once = format(
			"<!DOCTYPE a [<!ENTITY x '>'>]><a>\n\n<b><c/><d>1</d></b><!-- x --></a>",
		);
		expect(format(once)).toBe(once);
	});

	test.each([
		["<a><b></a>", "Mismatched tag", "</a>"],
		["<a><b/>", "Missing closing tag", "<a><b/>"],
		["<a x=1/>", "Attribute that XML doesn't understand", "x=1/>"],
		["<a x='1' x='2'/>", "Repeated attribute", "x='2'/>"],
		["<a>1 & 2</a>", "Unescaped &", "& 2</a>"],
		["<a>1 < 2</a>", "Unexpected <", "< 2</a>"],
		["<a/><b/>", "Second top-level element", "<b/>"],
		["<a/>text", "Text after the end", "text"],
		["text<a/>", "Text before the start", "text<a/>"],
		["<a><!-- x</a>", "Unfinished comment", "<!-- x</a>"],
		["<a", "Unfinished tag", "<a"],
		["</a>", "Closing tag without a start", "</a>"],
		["", "No elements", ""],
	])("explains the mistake in %j", (source, title, at) => {
		const result = formatXml(source);
		if (result.ok) throw new Error("Expected a mistake");
		expect(result.error.title).toBe(title);
		expect(source.slice(result.error.offset)).toBe(at);
	});
});
