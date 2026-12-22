/** Finds where each line starts, so that any of them can be drawn quickly. */
export function findLines(text: string): Uint32Array<ArrayBuffer> {
	const starts = [0];
	for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
		starts.push(i + 1);
	return new Uint32Array(starts);
}
