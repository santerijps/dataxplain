import { useEffect, useRef, useState } from "preact/hooks";
import { EXAMPLES } from "./examples";

interface EmptyProps {
	problem?: string;
	onExplain: (source: string | File) => void;
}

export function Empty({ problem, onExplain }: EmptyProps) {
	const [text, setText] = useState("");
	const [isBlocked, setIsBlocked] = useState(false);
	const box = useRef<HTMLTextAreaElement>(null);
	const picker = useRef<HTMLInputElement>(null);
	const hasText = text.trim() !== "";

	useEffect(() => box.current?.focus(), []);

	const paste = async () => {
		try {
			onExplain(await navigator.clipboard.readText());
		} catch {
			setIsBlocked(true);
			box.current?.focus();
		}
	};

	return (
		<div class="empty">
			<h1>
				<label for="paste">Paste your data</label>
			</h1>
			<p class="notice" role="status">
				{isBlocked
					? "Your browser didn't allow the button to paste. Paste into the box instead."
					: problem}
			</p>
			<div class="card">
				<textarea
					id="paste"
					ref={box}
					value={text}
					spellcheck={false}
					autocomplete="off"
					placeholder="JSON, YAML, TOML, XML, CSV, JWT, Base64, OpenAPI, HTTP files or plain text"
					onInput={(event) => setText(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (
							event.key !== "Enter" ||
							!(event.ctrlKey || event.metaKey)
						)
							return;
						event.preventDefault();
						if (hasText) onExplain(text);
					}}
				/>
				<div class="row">
					<button
						type="button"
						class="button main"
						onClick={() => (hasText ? onExplain(text) : paste())}
					>
						{hasText ? "Explain" : "Paste"}
					</button>
					<button
						type="button"
						class="button"
						onClick={() => picker.current?.click()}
					>
						Choose a file
					</button>
					<input
						ref={picker}
						type="file"
						hidden
						onChange={(event) => {
							const [file] = event.currentTarget.files ?? [];
							if (file) onExplain(file);
						}}
					/>
					<p class="wide">or drop one anywhere</p>
				</div>
			</div>
			<div class="row examples">
				<p id="examples">Or try</p>
				<ul aria-labelledby="examples">
					{EXAMPLES.map(({ name, make }) => (
						<li key={name}>
							<button
								type="button"
								onClick={() => onExplain(make())}
							>
								{name}
							</button>
						</li>
					))}
				</ul>
			</div>
		</div>
	);
}
