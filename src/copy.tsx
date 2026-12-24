import { useState } from "preact/hooks";

interface CopyProps {
	text: string;
	label: string;
}

export function Copy({ text, label }: CopyProps) {
	const [status, setStatus] = useState("Copy");
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setStatus("Copied");
		} catch {
			setStatus("Couldn't copy");
		}
		setTimeout(() => setStatus("Copy"), 1500);
	};
	return (
		<button type="button" class="button" onClick={copy}>
			<span aria-live="polite">{status}</span>
			<span class="hidden"> {label}</span>
		</button>
	);
}
