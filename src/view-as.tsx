interface ViewAsProps<Name extends string> {
	options: { name: Name; label: string; unavailable?: string }[];
	current: Name;
	onPick: (name: Name) => void;
}

/** Switches between ways to look at the same data. */
export function ViewAs<Name extends string>({
	options,
	current,
	onPick,
}: ViewAsProps<Name>) {
	return (
		<fieldset class="tabs">
			<legend class="hidden">Show</legend>
			{options.map(({ name, label, unavailable }) => (
				<button
					key={name}
					type="button"
					aria-pressed={name === current}
					aria-disabled={unavailable ? true : undefined}
					title={unavailable}
					onClick={() => onPick(name)}
				>
					{label}
				</button>
			))}
		</fieldset>
	);
}
