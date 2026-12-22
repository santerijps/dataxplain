import { describe, expect, test } from "bun:test";
import { explain } from "../src/explain";
import type { Explanation, RequestInfo } from "../src/types";

const orders = `@host = https://api.example.com/v2
@customer = c-1042
@token = {{login.response.body.$.token}}

### Sign in
# @name login
POST https://auth.example.com/login
Content-Type: application/x-www-form-urlencoded

user=aino%20k
&password={{password}}

### List orders
GET {{host}}/orders
    ?page=2
    &size={{$randomInt 1 10}}
Authorization: Bearer {{token}}
X-Api-Key: sk_live_12345

### Place an order
# Needs a customer
# that exists
< {% request.variables.set("nonce", "1") %}
POST {{host}}/orders?notify=true HTTP/1.1
Content-Type: application/json
Idempotency-Key: {{$guid}}

{"customerId":"{{customer}}","nonce":"{{nonce}}"}

> {%
  client.global.set("orderId", response.body.id);
%}
>> answer.json

###
DELETE {{host}}/orders/{{orderId}}
Authorization: Bearer {{token}}
`;

const read = (source: string, type?: Explanation["type"]) =>
	explain(source, { type });
const section = ({ sections }: Explanation, title: string) => {
	const found = sections.find((one) => one.title === title);
	if (found && "facts" in found)
		return found.facts.map(({ label, value }) => `${label}: ${value}`);
	return found && "fixes" in found
		? found.fixes.map(({ name, text }) => `${name} ${text}`)
		: undefined;
};
const only = async (source: string): Promise<RequestInfo> => {
	const { requests = [] } = await read(source, "http");
	const [request] = requests;
	if (!request || requests.length > 1)
		throw new Error(`Found ${requests.length} requests`);
	return request;
};

describe("HTTP files", () => {
	test("sums up the file", async () => {
		const result = await read(orders);
		expect(result.type).toBe("http");
		expect(result.summary).toBe(
			"4 requests to auth.example.com and api.example.com.",
		);
		expect(section(result, "Variables")).toEqual([
			"host: https://api.example.com/v2",
			"customer: c-1042",
			"token: Filled in from login",
			"password: Not set in this file",
			"nonce: Filled in by a script",
			"orderId: Filled in by a script",
		]);
		expect(section(result, "Before you share this")).toEqual([
			"X-Api-Key has a written-out key on line 18. Anyone with this file can use it.",
		]);
		expect(section(result, "Worth fixing")).toBeUndefined();
	});

	test("lists the requests", async () => {
		const { requests = [] } = await read(orders);
		expect(
			requests.map(({ method, path, title }) => [method, path, title]),
		).toEqual([
			["POST", "auth.example.com/login", "Sign in, named login"],
			["GET", "/orders", "List orders"],
			["POST", "/orders", "Place an order"],
			["DELETE", "/orders/{{orderId}}", ""],
		]);
		const [login, list, place] = requests;
		expect(login?.sends).toBe("Sends a form");
		expect(login?.form.map(({ name, value }) => [name, value])).toEqual([
			["user", "aino k"],
			["password", "{{password}}"],
		]);
		expect(list?.address).toBe(
			"https://api.example.com/v2/orders?page=2&size={{$randomInt 1 10}}",
		);
		expect(list?.query[1]?.note).toBe("A new random value each time");
		expect(place).toMatchObject({
			about: "Needs a customer that exists",
			sends: "Sends JSON",
			before: "Runs a script, which can prepare the request.",
			after: "Runs a script, which can check the answer or save parts of it. Saves the answer to answer.json.",
		});
		expect(place?.body?.text).toBe(
			'{\n  "customerId": "{{customer}}",\n  "nonce": "{{nonce}}"\n}',
		);
		expect(place?.headers).toEqual([
			{
				name: "Content-Type",
				value: "application/json",
				note: "Says that JSON is sent",
			},
			{
				name: "Idempotency-Key",
				value: "{{$guid}}",
				note: "Stops the same request being carried out twice. A new random ID each time",
			},
		]);
	});

	test("reads what is sent", async () => {
		const start = "POST https://example.com/a\nContent-Type:";
		expect(await only(`${start} text/csv\n\n< ./a.csv`)).toMatchObject({
			sends: "Sends the file ./a.csv",
		});
		expect((await only(`${start} {{type}}\n\na`)).sends).toBe(
			"Sends {{type}}",
		);
		expect(
			(await only(`@type = application/xml\n${start} {{type}}\n\n<a/>`))
				.sends,
		).toBe("Sends XML");
		expect(
			(await only("GET https://example.com\n\n@a = 1\n# done")).sends,
		).toBe("");
		// A body that isn't quite JSON is shown as it was written.
		expect(
			(await only(`${start} application/json\n\n{"a": {{a}}}`)).body
				?.text,
		).toBe('{"a": {{a}}}');
	});

	test("uses the Host header for short addresses", async () => {
		const request = await only("GET /a HTTP/1.1\nHost: example.com");
		expect(request.address).toBe("example.com/a");
	});

	test("points out certain mistakes", async () => {
		const result = await read(
			'# @name a\nPOST https://example.com/a\nAccept: */*\n{"b": 1}\n###\n# @name a\nGET {{host}}/b\n###\nnot a request',
			"http",
		);
		expect(section(result, "Worth fixing")).toEqual([
			"Line 4 isn't a header. Leave an empty line between the headers and what is sent.",
			"Line 9 should start a request, but it has no address that can be read.",
			"a is used again as a name on line 7. Each request needs its own.",
		]);
		expect(result.requests?.[0]?.body?.text).toBe('{\n  "b": 1\n}');
	});

	test("variables that contain each other don't go on forever", async () => {
		const lines = ["@a0 = {{a0}}xx"];
		for (let i = 1; i < 60; i++)
			lines.push(`@a${i} = {{a${i - 1}}}{{a${i - 1}}}`);
		const result = await read(`${lines.join("\n")}\nGET {{a59}}/x`);
		expect(result.requests).toHaveLength(1);
	});

	test("reads awkward text quickly", async () => {
		const start = performance.now();
		for (const text of [
			"{{".repeat(1e5),
			`x${" ".repeat(1e5)}y`,
			`{{${" ".repeat(1e5)}`,
		])
			await read(
				`GET https://example.com/${text}\nA: ${text}\n\n${text}`,
				"http",
			);
		expect(performance.now() - start).toBeLessThan(1000);
	});

	test("says when it can't be read", async () => {
		expect((await read("hello", "http")).summary).toContain(
			"can't be read",
		);
		expect((await read(orders, "text")).requests).toBeUndefined();
	});
});

describe("secrets", () => {
	const found = async (lines: string) =>
		section(
			await read(`GET https://example.com\n${lines}`, "http"),
			"Before you share this",
		)?.map((text) => text.replace(/ has a written-out| on line.*/g, ""));

	test("finds the ones that are written out", async () => {
		expect(await found("Authorization: Bearer eyJhbGciOi.x.y")).toEqual([
			"Authorization token",
		]);
		expect(await found("Authorization: Basic YTpi")).toEqual([
			"Authorization password",
		]);
		expect(await found("Cookie: session=abc")).toEqual(["Cookie cookie"]);
		expect(
			await found('A: b\n\n{"clientSecret": "s3cr3t", "user": "a"}'),
		).toEqual(["clientSecret secret"]);
		expect(await found("A: b\n\nuser=a&password=hunter2")).toEqual([
			"password password",
		]);
	});

	test("leaves variables and placeholders alone", async () => {
		for (const line of [
			"Authorization: Bearer {{token}}",
			"Authorization: {{$processEnv SECRET}}",
			"Authorization: Bearer <token>",
			"X-Api-Key: your-api-key",
			'A: b\n\n{"password": "{{password}}", "monkey": "business"}',
		])
			expect(await found(line)).toBeUndefined();
	});
});
