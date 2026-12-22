import { describe, expect, test } from "bun:test";
import { explain } from "../src/explain";
import type { ApiField, ApiTypePart, Explanation } from "../src/types";

const checkout = `openapi: 3.1.0
info: { title: Checkout API, version: 2.14.0 }
servers:
  - { url: "https://{region}.example.com/v2", description: Production, variables: { region: { default: eu } } }
security: [{ token: [] }]
tags: [{ name: Refunds }, { name: Orders }]
paths:
  /orders:
    post:
      tags: [Orders]
      summary: Place an order
      operationId: placeOrder
      parameters:
        - { name: Idempotency-Key, in: header, schema: { type: string }, description: "Stops *repeats*. See [docs](https://example.com)." }
      requestBody:
        content:
          application/json: { schema: { $ref: "#/components/schemas/NewOrder" } }
          application/xml: { schema: { $ref: "#/components/schemas/NewOrder" } }
      responses:
        "201": { description: The order was placed, content: { application/json: { schema: { $ref: "#/components/schemas/Order" } } } }
        default: { $ref: "#/components/responses/Problem" }
  /orders/{id}:
    parameters: [{ $ref: "#/components/parameters/Id" }]
    put: { tags: [Orders], deprecated: true, summary: Use PATCH, responses: {} }
  /health:
    get: { security: [], responses: { "200": { description: Up } } }
webhooks:
  orderShipped:
    post: { summary: An order left, responses: {} }
components:
  securitySchemes: { token: { type: http, scheme: bearer } }
  parameters:
    Id: { name: id, in: path, required: true, schema: { type: string, format: uuid } }
  responses:
    Problem: { description: Something is wrong }
  schemas:
    Id: { type: string, format: uuid }
    Item:
      type: object
      required: [sku]
      properties:
        sku: { type: string, maxLength: 20 }
        parts: { type: array, items: { $ref: "#/components/schemas/Item" } }
    NewOrder:
      type: object
      required: [customerId, items]
      properties:
        customerId: { $ref: "#/components/schemas/Id" }
        items: { type: array, minItems: 1, maxItems: 50, items: { $ref: "#/components/schemas/Item" } }
        currency: { enum: [EUR, SEK, NOK], default: EUR }
        note: { type: [string, "null"] }
        extra: { type: object, additionalProperties: { type: integer } }
        address: { type: object, properties: { city: { type: string } } }
    Order:
      allOf:
        - $ref: "#/components/schemas/NewOrder"
        - { type: object, required: [id], properties: { id: { type: integer, readOnly: true } } }
`;

const read = (source: string, type?: Explanation["type"]) =>
	explain(source, { type });
const say = (parts: ApiTypePart[] = []) =>
	parts.map(({ text }) => text).join("");
const list = (fields: ApiField[] = []) =>
	Object.fromEntries(
		fields.map(({ name, type, note }) => [name, `${say(type)} | ${note}`]),
	);
const section = ({ sections }: Explanation, title: string) => {
	const found = sections.find((one) => one.title === title);
	if (found && "facts" in found)
		return found.facts.map(({ label, value }) => `${label}: ${value}`);
	return found && "fixes" in found
		? found.fixes.map(({ name, text }) => `${name} ${text}`)
		: undefined;
};
const endpoint = ({ api }: Explanation, path: string) => {
	const found = api?.groups
		.flatMap(({ endpoints }) => endpoints)
		.find((one) => one.path === path);
	if (!found) throw new Error(`No ${path}`);
	return found;
};

describe("OpenAPI 3", () => {
	test("sums up the API", async () => {
		const result = await read(checkout);
		expect(result.type).toBe("openapi");
		expect(result.summary).toBe(
			"Checkout API: 3 endpoints in 2 groups, and 1 webhook.",
		);
		expect(section(result, "At a glance")?.slice(0, 5)).toEqual([
			"API version: 2.14.0",
			"Endpoints: 3",
			"Webhooks: 1",
			"Data types: 4",
			"Written in: YAML, OpenAPI 3.1",
		]);
		expect(section(result, "Addresses")).toEqual([
			"Production: https://eu.example.com/v2",
		]);
		expect(section(result, "Signing in")).toEqual([
			"Bearer token: 2 endpoints",
			"None: 1 endpoint",
		]);
		expect(section(result, "Worth fixing")).toBeUndefined();
		expect(result.api?.groups.map(({ name }) => name)).toEqual([
			"Orders",
			"Other",
			"Webhooks",
		]);
	});

	test("describes an endpoint in plain words", async () => {
		const result = await read(checkout);
		const order = endpoint(result, "/orders");
		expect(order).toMatchObject({
			method: "POST",
			title: "Place an order",
			signIn: "Needs a sign-in: Bearer token.",
		});
		expect(list(order.parameters)).toEqual({
			"Idempotency-Key":
				"text, in a header | Optional. Stops repeats. See docs.",
		});
		expect(order.send).toEqual([
			{
				type: [
					{
						text: "NewOrder",
						reference: "#/components/schemas/NewOrder",
					},
				],
				formats: ["JSON", "XML"],
			},
		]);
		expect(
			order.answers.map(({ code, name, type, note }) => [
				code,
				name,
				say(type),
				note,
			]),
		).toEqual([
			["201", "Created", "Order", "The order was placed"],
			["", "Anything else", "", "Something is wrong"],
		]);
		expect(
			list(result.api?.types.get("#/components/schemas/NewOrder")),
		).toEqual({
			customerId: "text (uuid) | Required",
			items: "list of Item | Required, 1 to 50 items",
			currency: "EUR, SEK or NOK | Optional, EUR if left out",
			note: "text or null | Optional",
			extra: "object, each value: whole number | Optional",
			address: "object | Optional",
		});
	});

	test("includes what a type takes over from others, and types inside themselves", async () => {
		const types = (await read(checkout)).api?.types;
		const order = list(types?.get("#/components/schemas/Order"));
		expect(Object.keys(order)).toHaveLength(7);
		expect(order.id).toBe("whole number | Required, only in answers");
		expect(list(types?.get("#/components/schemas/Item"))).toEqual({
			sku: "text | Required, at most 20 characters",
			parts: "list of Item | Optional",
		});
	});

	test("shows outdated endpoints and shared parameters", async () => {
		const result = await read(checkout);
		const old = endpoint(result, "/orders/{id}");
		expect(old.isOutdated).toBe(true);
		expect(list(old.parameters)).toEqual({
			id: "text (uuid), in the path | Required",
		});
		expect(endpoint(result, "/health").signIn).toBe("No sign-in needed.");
	});

	test("the type can still be changed, and converted", async () => {
		expect((await read(checkout, "yaml")).api).toBeUndefined();
		expect((await read(checkout, "yaml")).type).toBe("yaml");
		expect((await read(checkout)).conversion?.from).toBe("yaml");
		expect((await read('{"openapi":"3.0.0"}')).type).toBe("json");
		expect((await read("a: 1\nb: 2", "openapi")).summary).toContain(
			"can't be read",
		);
		expect((await read('{"openapi":}', "openapi")).sections[0]?.kind).toBe(
			"problem",
		);
	});

	test("inside Base64", async () => {
		const result = await read(Buffer.from(checkout).toString("base64"));
		expect(result.suffix).toBe("containing an OpenAPI spec");
		expect(result.api?.groups).toHaveLength(3);
	});
});

test("Swagger 2.0", async () => {
	const result = await read(
		JSON.stringify({
			swagger: "2.0",
			info: { title: "Pets", version: "1" },
			host: "example.com",
			basePath: "/api",
			schemes: ["https"],
			consumes: ["application/json"],
			securityDefinitions: {
				key: { type: "apiKey", in: "header", name: "X-Key" },
			},
			security: [{ key: [] }, {}],
			paths: {
				"/pets": {
					post: {
						parameters: [
							{
								in: "body",
								name: "pet",
								schema: { $ref: "#/definitions/Pet" },
							},
							{
								in: "query",
								name: "limit",
								type: "integer",
								maximum: 10,
							},
						],
						responses: {
							200: {
								description: "Done",
								schema: {
									type: "array",
									items: { $ref: "#/definitions/Pet" },
								},
							},
						},
					},
				},
				"/photo": {
					post: {
						parameters: [
							{
								in: "formData",
								name: "photo",
								type: "file",
								required: true,
							},
						],
						responses: {},
					},
				},
			},
			definitions: { Pet: { properties: { name: { type: "string" } } } },
		}),
	);
	expect(result.summary).toBe("Pets: 2 endpoints.");
	expect(section(result, "Addresses")).toEqual([
		"Address: https://example.com/api",
	]);
	const pets = endpoint(result, "/pets");
	expect(pets.signIn).toBe(
		"Signing in is optional: API key in a header (X-Key).",
	);
	expect(list(pets.parameters)).toEqual({
		limit: "whole number, in the query | Optional, at most 10",
	});
	expect(pets.send.map(({ type, formats }) => [say(type), formats])).toEqual([
		["Pet", ["JSON"]],
	]);
	expect(say(pets.answers[0]?.type)).toBe("list of Pet");
	const [form] = endpoint(result, "/photo").send;
	expect(form?.formats).toEqual(["a form with files"]);
	expect(list(form?.type[0]?.fields)).toEqual({ photo: "file | Required" });
});

describe("what is wrong or missing", () => {
	test("lists certain mistakes with their line", async () => {
		const result = await read(`openapi: 3.0.0
info: { title: A }
paths:
  /a/{id}:
    get:
      operationId: same
      security: [{ missing: [] }]
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Gone" }
  /b:
    get: { operationId: same, responses: {} }
components:
  examples:
    one: { value: { $ref: "#/not/real" } }
  schemas:
    Fine:
      example: { $ref: "#/not/real/either" }
`);
		expect(section(result, "Worth fixing")).toEqual([
			"GET /a/{id} has {id} in its path, but no parameter with that name.",
			"same is the ID of more than one endpoint. Each needs its own.",
			"Gone is used on line 13, but isn't defined anywhere.",
			"missing is used as a way to sign in, but isn't defined anywhere.",
		]);
	});

	test("names other files without opening them or guessing about them", async () => {
		const result = await read(`openapi: 3.0.0
info: { title: A }
paths:
  /a/{id}:
    get: { $ref: "get-a.yaml" }
  /b/{id}:
    get:
      parameters: [{ $ref: "common.yaml#/Id" }]
      responses: {}
`);
		expect(section(result, "Worth fixing")).toBeUndefined();
		expect(section(result, "Defined elsewhere")?.toSorted()).toEqual([
			"common.yaml is needed for the full picture, but isn't opened.",
			"get-a.yaml is needed for the full picture, but isn't opened.",
		]);
		expect(endpoint(result, "/a/{id}").title).toBe(
			"Described in get-a.yaml",
		);
	});

	test("survives references that go in circles or multiply", async () => {
		const lines = [
			"  schemas:",
			"    S0: &s0 { type: object, properties: { x: { type: string } } }",
		];
		for (let i = 1; i < 30; i++)
			lines.push(
				`    S${i}: &s${i} { type: object, properties: { a: *s${i - 1}, b: *s${i - 1} } }`,
			);
		const result = await read(`openapi: 3.0.0
info: { title: A }
components:
${lines.join("\n")}
    Loop: { $ref: "#/components/schemas/Loop" }
    Self: { allOf: [{ $ref: "#/components/schemas/Self" }] }
paths:
  /a:
    get:
      responses:
        "200": { description: OK, content: { application/json: { schema: { $ref: "#/components/schemas/S29" } } } }
        "400": { description: OK, content: { application/json: { schema: { $ref: "#/components/schemas/Loop" } } } }
        "500": { description: OK, content: { application/json: { schema: { $ref: "#/components/schemas/Self" } } } }
`);
		expect(endpoint(result, "/a").answers).toHaveLength(3);
	});
});
