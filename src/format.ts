const wholeNumber = new Intl.NumberFormat("en-GB");
const oneDecimal = new Intl.NumberFormat("en-GB", {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});

export const formatNumber = (value: number) => wholeNumber.format(value);

/** "1 row", "2 rows" */
export function count(value: number, one: string, many = `${one}s`): string {
	return `${formatNumber(value)} ${value === 1 ? one : many}`;
}

export function formatSize(bytes: number): string {
	if (bytes < 1024) return count(bytes, "byte");
	if (bytes < 1024 ** 2) return `${oneDecimal.format(bytes / 1024)} KB`;
	return `${oneDecimal.format(bytes / 1024 ** 2)} MB`;
}

/** In the viewer's own time zone unless one is given. */
export function formatTime(milliseconds: number, timeZone?: string): string {
	return new Intl.DateTimeFormat("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		timeZone,
		timeZoneName: "short",
	}).format(milliseconds);
}

const UNITS: [name: string, milliseconds: number][] = [
	["year", 365 * 86_400_000],
	["day", 86_400_000],
	["hour", 3_600_000],
	["minute", 60_000],
	["second", 1000],
];

/** The largest whole unit, such as "3 hours". */
export function formatDuration(milliseconds: number): string {
	const size = Math.abs(milliseconds);
	const [name, unit] = UNITS.find(([, length]) => size >= length) ?? [
		"second",
		1000,
	];
	return count(Math.floor(size / unit), name);
}
