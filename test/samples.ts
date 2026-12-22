import type { DataType } from "../src/types";

export interface Sample {
	name: string;
	type: DataType;
	alternative?: DataType;
	source: string;
}

const base64 = (text: string) => Buffer.from(text).toString("base64");
const base64Url = (value: unknown) =>
	Buffer.from(JSON.stringify(value)).toString("base64url");

export const makeJwt = (
	payload: object,
	header: object = { alg: "RS256", typ: "JWT" },
) => `${base64Url(header)}.${base64Url(payload)}.c2lnbmF0dXJl`;

const token = makeJwt({ sub: "user_1", exp: 1_797_933_600 });

/** All invented, but shaped like what people really copy. */
export const samples: Sample[] = [
	// JSON
	{
		name: "minified object",
		type: "json",
		source: '{"id":1,"tags":["a","b"]}',
	},
	{ name: "list of objects", type: "json", source: '[{"id":1},{"id":2}]' },
	{ name: "list of numbers", type: "json", source: "[1, 2, 3]" },
	{ name: "empty object", type: "json", source: "{}" },
	{
		name: "padded with blank lines",
		type: "json",
		source: '\n\n  {"a": 1}\n\n',
	},
	{ name: "escaped JSON in a string", type: "json", source: '"{\\"a\\":1}"' },
	{ name: "trailing comma", type: "json", source: '{"a": 1,}' },
	{
		name: "with comments",
		type: "json",
		source: '{\n  // note\n  "a": 1\n}',
	},
	{ name: "cut off", type: "json", source: '{"a": {"b": [1, 2' },
	{
		name: "JavaScript object",
		type: "json",
		source: "{ name: 'Aino', age: 30 }",
	},
	{
		name: "Python dictionary",
		type: "json",
		source: "{'a': True, 'b': None}",
	},
	{ name: "JSON lines", type: "json", source: '{"a":1}\n{"a":2}' },
	// JWT
	{ name: "token", type: "jwt", source: token },
	{ name: "token with Bearer", type: "jwt", source: `Bearer ${token}` },
	{
		name: "whole header",
		type: "jwt",
		source: `Authorization: Bearer ${token}`,
	},
	{ name: "quoted token", type: "jwt", source: `"${token}"` },
	{
		name: "unsigned token",
		type: "jwt",
		source: `${base64Url({ alg: "none" })}.${base64Url({ sub: "1" })}.`,
	},
	// Base64
	{ name: "encoded JSON", type: "base64", source: base64('{"a":1,"b":2}') },
	{ name: "encoded word", type: "base64", source: base64("password") },
	{
		name: "encoded Finnish",
		type: "base64",
		source: base64("Hyvää päivää, mitä kuuluu tänään?"),
	},
	{
		name: "wrapped lines",
		type: "base64",
		source: (
			base64("A longer text that wraps. ".repeat(8)).match(/.{1,76}/g) ??
			[]
		).join("\n"),
	},
	{
		name: "PNG as a data address",
		type: "base64",
		source: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
	},
	{
		name: "256-bit key",
		type: "base64",
		source: "q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA=",
	},
	{
		name: "URL-safe JSON",
		type: "base64",
		source: base64Url({ next: "page?2>>", size: 50 }),
	},
	// XML
	{
		name: "with declaration",
		type: "xml",
		source: '<?xml version="1.0"?>\n<a><b>1</b></a>',
	},
	{
		name: "without declaration",
		type: "xml",
		source: '<note id="1"><to>Aino</to><br/></note>',
	},
	{
		name: "SVG",
		type: "xml",
		source: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>',
	},
	{
		name: "namespaces",
		type: "xml",
		source: '<s:Envelope xmlns:s="urn:x"><s:Body><![CDATA[a < b]]></s:Body></s:Envelope>',
	},
	// TOML
	{
		name: "Cargo manifest",
		type: "toml",
		source: '[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nserde = { version = "1", features = ["derive"] }',
	},
	{
		name: "lists of tables",
		type: "toml",
		source: "# routes\n[[routes]]\npath = '/a'\ntimeout = 30\n[[routes]]\npath = '/b'",
	},
	{
		name: "multi-line values",
		type: "toml",
		source: 'names = [\n  "a",\n  "b",\n]\ntext = """\nhello: there\n"""\nwhen = 2026-12-22T09:00:00Z',
	},
	// YAML
	{
		name: "Kubernetes",
		type: "yaml",
		source: "apiVersion: v1\nkind: Service\nmetadata:\n  name: web\nspec:\n  ports:\n    - port: 80\n      targetPort: 8080",
	},
	{
		name: "Docker Compose",
		type: "yaml",
		source: 'services:\n  web:\n    image: "nginx:1.27"\n    ports:\n      - "80:80"',
	},
	{
		name: "GitHub workflow",
		type: "yaml",
		source: "name: CI\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v7\n      - run: |\n          echo hi: there\n          make",
	},
	{
		name: "flat settings",
		type: "yaml",
		source: "host: localhost\nport: 5432\nssl: false",
	},
	{
		name: "list of objects",
		type: "yaml",
		source: "- id: 1\n  name: Aino\n- id: 2\n  name: Jonas",
	},
	{
		name: "OpenAPI",
		type: "yaml",
		source: "openapi: 3.1.0\npaths:\n  /orders/{id}:\n    get:\n      summary: Get an order",
	},
	{
		name: "with document marker",
		type: "yaml",
		source: "---\ntitle: Hello\n",
	},
	// CSV
	{
		name: "comma separated",
		type: "csv",
		source: "id,name\n1,Aino\n2,Jonas",
	},
	{ name: "semicolons", type: "csv", source: "id;price\n1;2,50\n2;3,75" },
	{
		name: "tabs from a spreadsheet",
		type: "csv",
		source: "Name\tCity\nAino\tTampere",
	},
	{
		name: "quoted cells",
		type: "csv",
		source: 'id,note\n1,"Hello, world"\n2,"Two\nlines"',
	},
	{ name: "blank cells", type: "csv", source: "a,b,c\n1,,\n,2,3\n" },
	{
		name: "Windows line endings",
		type: "csv",
		source: "a,b,c\r\n1,2,3\r\n4,5,6\r\n",
	},
	// Plain text, and things that only look like data
	{
		name: "sentence",
		type: "text",
		source: "The release went out at 14:00, and all is well.",
	},
	{ name: "one word", type: "text", source: "internationalization" },
	{ name: "number", type: "text", source: "42" },
	{
		name: "UUID",
		type: "text",
		source: "3f2b8c1e-9d47-4a6b-8e21-5c0f7a9b1d34",
	},
	{
		name: "commit ID",
		type: "text",
		source: "9fceb02d0ae598e95dc970b74767f19372d61af8",
	},
	{
		name: "web address",
		type: "text",
		source: "https://example.com/a?b=1&c=2",
	},
	{
		name: "file path",
		type: "text",
		source: "/usr/local/share/applications",
	},
	{ name: "domain name", type: "text", source: "www.example.com" },
	{ name: "version", type: "text", source: "1.22.333" },
	{
		name: "log lines",
		type: "text",
		source: "[INFO] 12:00:01 started\n[WARN] 12:00:02 slow: 300 ms",
	},
	{
		name: "dated log lines",
		type: "text",
		source: "[2026-12-22] started\n[2026-12-22] stopped",
	},
	{
		name: "error with a cause",
		type: "text",
		source: "Error: request failed: timeout\n    at send (app.js:10:5)",
	},
	{
		name: "prose with commas",
		type: "text",
		alternative: "csv",
		source: "Hello, world\nGoodbye, moon",
	},
	{
		name: "note",
		type: "text",
		alternative: "yaml",
		source: "Reminder: raise the refund timeout\nNext step: watch the queue",
	},
	{
		name: "bullet list",
		type: "text",
		alternative: "yaml",
		source: "- buy milk\n- call Jonas",
	},
	{
		name: "environment file",
		type: "text",
		source: "API_HOST=example.com\nAPI_NAME=orders",
	},
	{
		name: "INI file",
		type: "text",
		source: "[core]\neditor = vim\npager = less",
	},
	{
		name: "HTML page",
		type: "text",
		source: "<!doctype html>\n<html><head><meta charset=utf-8></head><body><p>Hi<br></body></html>",
	},
	{
		name: "JavaScript",
		type: "text",
		source: "const a = 1;\nconsole.log(a);",
	},
	{
		name: "JavaScript calls",
		type: "text",
		alternative: "csv",
		source: "add(1, 2);\nadd(3, 4);",
	},
	{ name: "Python", type: "text", source: "def f(x):\n    return x + 1" },
	{ name: "CSS", type: "text", source: "a {\n  color: red;\n}" },
	{
		name: "SQL",
		type: "text",
		source: "SELECT id, name\nFROM users\nWHERE id = 1",
	},
	{
		name: "Markdown table",
		type: "text",
		source: "| a | b |\n| - | - |\n| 1 | 2 |",
	},
	{ name: "template", type: "text", source: "{{ user.name }}" },
	{
		name: "broken with declaration",
		type: "xml",
		source: '<?xml version="1.0"?>\n<a><b></a>',
	},
	{
		name: "HTML fragment",
		type: "text",
		alternative: "xml",
		source: "<p>One<br>Two</p>",
	},
	{
		name: "XML with a mistake",
		type: "text",
		alternative: "xml",
		source: "<a><b></a>",
	},
	{
		name: "one uneven row",
		type: "text",
		alternative: "csv",
		source: "a,b,c\n1,2,3\n4,5,6\n7,8,9\n1,2,3\n4,5",
	},
	{ name: "spreadsheet without header", type: "csv", source: "1\t2\n3\t4" },
	{
		name: "Helm values",
		type: "yaml",
		source: "image:\n  tag: v1\n# comment\nargs: ['--x', \"--y\"]\nurl: https://example.com:8080/a",
	},
	{
		name: "Pyproject",
		type: "toml",
		source: '[tool.ruff]\nline-length = 100\n[tool.ruff.lint]\nselect = ["E", "F"]',
	},
	{
		name: "YAML indented with tabs",
		type: "text",
		alternative: "yaml",
		source: "web:\n\timage: nginx\n\tport: 80",
	},
	{
		name: "requests",
		type: "http",
		source: "### List\nGET https://example.com/orders\n\n###\nDELETE https://example.com/orders/1",
	},
	{
		name: "a raw request",
		type: "http",
		source: "GET /orders?id=1 HTTP/1.1\nHost: example.com",
	},
	{
		name: "requests after settings",
		type: "http",
		source: "@host = example.com\n\n# @name login\nPOST {{host}}/login\nAccept: */*",
	},
	{
		name: "a lone request",
		type: "text",
		alternative: "http",
		source: "GET https://example.com/orders",
	},
	{
		name: "a request in a sentence",
		type: "text",
		source: "GET /orders returns every order.\nPOST /orders adds one.",
	},
	{ name: "list of endpoints", type: "text", source: "GET /a\nPOST /b" },
	{
		name: "request log",
		type: "text",
		source: "GET /a HTTP/1.1\nGET /b HTTP/1.1\nPOST /c HTTP/1.1",
	},
	{
		name: "server log",
		type: "text",
		source: '1.2.3.4 - - [22/Dec/2026:10:00:00] "GET /a HTTP/1.1" 200 12\nGET /a 200 12ms',
	},
	{
		name: "API documentation",
		type: "text",
		source: "# Orders\n\nHow to use the API.\n\n### List orders\n\nGET /orders\n\nReturns a list.",
	},
	{
		name: "shell script with curl",
		type: "text",
		source: "#!/bin/sh\n### Fetch\ncurl https://example.com/a\n### Again\ncurl https://example.com/b",
	},
	{
		name: "Makefile",
		type: "text",
		source: "build: main.c\n\tcc -o app main.c\nclean:\n\trm -f app",
	},
];
