import type { RefObject } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";

/** Up to this many rows are simply all drawn. */
const DRAW_ALL = 1000;
const EXTRA_ROWS = 40;

/** Works out which rows of a long, scrolling box need to be drawn. */
export function useWindow(
	box: RefObject<HTMLElement | null>,
	rows: number,
	rowHeight: number,
) {
	const [first, setFirst] = useState(0);
	const [height, setHeight] = useState(0);
	const isWindowed = rows > DRAW_ALL;

	useLayoutEffect(() => {
		const element = box.current;
		if (!element) return;
		const observer = new ResizeObserver(() =>
			setHeight(element.clientHeight),
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	return {
		from: isWindowed ? Math.max(0, first - EXTRA_ROWS) : 0,
		to: isWindowed
			? Math.min(rows, first + Math.ceil(height / rowHeight) + EXTRA_ROWS)
			: rows,
		onScroll: () => {
			if (isWindowed && box.current)
				setFirst(Math.floor(box.current.scrollTop / rowHeight));
		},
	};
}
