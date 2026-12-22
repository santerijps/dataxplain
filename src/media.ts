const MEDIA: Record<string, string> = {
	"*/*": "any format",
	"application/x-www-form-urlencoded": "a form",
	"application/octet-stream": "a file",
	"multipart/form-data": "a form with files",
	"text/csv": "CSV",
	"text/html": "HTML",
	"text/plain": "plain text",
};

/** Turns "application/json; charset=utf-8" into "JSON". */
export function nameMedia(media: string): string {
	const type = (media.toLowerCase().split(";")[0] ?? "").trim();
	if (Object.hasOwn(MEDIA, type)) return MEDIA[type] ?? media;
	if (/[/+]json$/.test(type)) return "JSON";
	if (/[/+]xml$/.test(type)) return "XML";
	if (/[/+]yaml$/.test(type)) return "YAML";
	return media;
}
