/** Invented data, so that someone without any at hand can see what the app does. */
export const EXAMPLES: { name: string; make: () => string }[] = [
	{ name: "A login token", make: makeToken },
	{
		name: "JSON",
		make: () =>
			'{"order":"A-1042","currency":"EUR","paid":true,"customer":{"name":"Maya Lind","country":"FI"},"items":[{"sku":"MUG-01","qty":2,"price":14.5},{"sku":"TEE-07","qty":1,"price":29}]}',
	},
	{
		name: "A CSV table",
		make: () =>
			"id,name,country,total\n1001,Ana Reis,PT,20.50\n1002,Ben Okoro,,13.00\n1003,Chi Tran,VN,99.00\n1004,Dana Weiss,DE,\n1005,Eero Laine,FI,42.75\n1006,Farah Aziz,,18.20\n",
	},
	{
		name: "JSON with a mistake",
		make: () =>
			'{\n  "order": "A-1042",\n  "currency": "EUR",\n  "paid": true,\n  "customer": {\n    "name": "Maya Lind"\n    "country": "FI"\n  }\n}',
	},
];

/** Made when it is opened, so that it is always partway through its hour. */
function makeToken(): string {
	const issued = Math.floor(Date.now() / 1000) - 42 * 60;
	const encode = (value: object) =>
		btoa(JSON.stringify(value))
			.replaceAll("+", "-")
			.replaceAll("/", "_")
			.replaceAll("=", "");
	const header = encode({ alg: "RS256", typ: "JWT", kid: "2026-11" });
	const payload = encode({
		iss: "https://auth.example.com",
		sub: "user_4821",
		aud: "orders-api",
		iat: issued,
		exp: issued + 3600,
		scope: "orders:read orders:write",
		email: "maya@example.com",
	});
	return `${header}.${payload}.c2lnbmF0dXJlLWdvZXMtaGVyZQ`;
}
