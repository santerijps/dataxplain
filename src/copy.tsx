import { useState } from "preact/hooks";

export function Copy({ text, label }: { text: string; label: string }) {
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
		<button type="button" class="button main" onClick={copy}>
			<span aria-live="polite">{status}</span>
			<span class="hidden"> {label}</span>
		</button>
	);
}

export function OutputBar({ title, text }: { title: string; text: string }) {
	return (
		<div class="bar">
			<h2>{title}</h2>
			<Copy text={text} label={title} />
		</div>
	);
}
