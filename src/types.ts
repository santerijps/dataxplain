export const TYPES = {
	json: "JSON",
	yaml: "YAML",
	toml: "TOML",
	xml: "XML",
	csv: "CSV",
	openapi: "an OpenAPI spec",
	http: "an HTTP file",
	jwt: "a JWT",
	base64: "Base64",
	text: "plain text",
} as const;

export type DataType = keyof typeof TYPES;

export interface Fact {
	label: string;
	value: string;
	/** The name used in the data itself, shown beside a plain-word label. */
	raw?: string;
	/** More about the value, such as its type. */
	note?: string;
	/** The label is a name from the data, not our own wording. */
	isName?: boolean;
	/** The value is something to copy or type, such as an address. */
	isCode?: boolean;
}

interface FactsSection {
	kind: "facts";
	title: string;
	facts: Fact[];
}

export interface LifetimeSection {
	kind: "lifetime";
	title: string;
	/** Share of the bar to fill, from 0 to 1. */
	filled: number;
	start: string;
	end: string;
	facts: Fact[];
}

interface NoteSection {
	kind: "note";
	title: string;
	strong: string;
	text: string;
}

interface ProblemSection {
	kind: "problem";
	title: string;
	strong: string;
	text: string;
	/** The text around the mistake, with the offending part in the middle. */
	excerpt?: [before: string, at: string, after: string];
}

interface ColumnsSection {
	kind: "columns";
	title: string;
	columns: { name: string; type: string; blank: string }[];
	/** How many columns were left out of the list. */
	more: number;
}

export interface Fix {
	name: string;
	text: string;
}

interface FixesSection {
	kind: "fixes";
	title: string;
	fixes: Fix[];
	/** How many were left out of the list. */
	more: number;
}

export type Section =
	| ColumnsSection
	| FactsSection
	| FixesSection
	| LifetimeSection
	| NoteSection
	| ProblemSection;

export type Language = "json" | "yaml" | "toml" | "xml" | "text";

export interface Column {
	name: string;
	/** Length of the longest cell. */
	width: number;
}

/** Cells are read from the text when they are drawn, which keeps huge tables fast. */
export interface Table {
	columns: Column[];
	delimiter: string;
	/** Where each row starts in the text. */
	rowStarts: Uint32Array<ArrayBuffer>;
}

export interface Output {
	title: string;
	text: string;
	language: Language;
	table?: Table;
	error?: { line: number; message: string };
}

// OpenAPI

/** A piece of a type's description. Some can be opened to see their fields. */
export interface ApiTypePart {
	text: string;
	/** Where the fields of a named type are found. */
	reference?: string;
	/** The fields of a type without a name. */
	fields?: ApiField[];
}

export interface ApiField {
	name: string;
	type: ApiTypePart[];
	note: string;
}

export interface ApiBody {
	type: ApiTypePart[];
	/** In words, such as "JSON" or "a form". */
	formats: string[];
}

export interface ApiAnswer {
	/** Empty for the answer that covers everything else. */
	code: string;
	name: string;
	type: ApiTypePart[];
	note: string;
}

export interface ApiEndpoint {
	method: string;
	path: string;
	title: string;
	about: string;
	isOutdated: boolean;
	signIn: string;
	parameters: ApiField[];
	send: ApiBody[];
	answers: ApiAnswer[];
}

export interface ApiGroup {
	name: string;
	endpoints: ApiEndpoint[];
}

export interface Api {
	groups: ApiGroup[];
	/** The fields of named types, which can refer to each other. */
	types: Map<string, ApiField[]>;
}

// HTTP files

export interface RequestItem {
	name: string;
	value: string;
	note: string;
}

export interface RequestInfo {
	method: string;
	path: string;
	title: string;
	about: string;
	/** With the variables filled in that are set in the file. */
	address: string;
	query: RequestItem[];
	headers: RequestItem[];
	/** What is sent, in words. Empty if nothing is. */
	sends: string;
	form: RequestItem[];
	body?: Output;
	before: string;
	after: string;
	isCurl: boolean;
}

/** The types that can be converted to each other. */
export const FORMATS = ["json", "yaml", "toml", "csv"] as const;
export type Format = (typeof FORMATS)[number];

export interface Convertible {
	from: Format;
	/** Why the data doesn't fit some formats. */
	unavailable: Partial<Record<Format, string>>;
	/** What to convert, when it isn't simply what was pasted. */
	source?: string;
}

export interface Explanation {
	type: DataType;
	/** Follows the type in the headline, such as "containing JSON". */
	suffix?: string;
	/** Another type the data could reasonably be. */
	alternative?: DataType;
	summary: string;
	sections: Section[];
	outputs: Output[];
	/** Missing when the data can't be converted at all. */
	conversion?: Convertible;
	/** The parts of a JWT, as they were pasted. */
	token?: string[];
	/** Listed after the sections, if the data describes an API. */
	api?: Api;
	/** Listed after the sections, if the data is a file with HTTP requests. */
	requests?: RequestInfo[];
}
