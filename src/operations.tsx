import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { formatNumber } from "./format";

/** Shorter lists are quicker to look through than to search. */
const SEARCH_FROM = 20;
/** Drawing many thousands at once would take seconds. */
const MAX_SHOWN = 2000;

interface Operation {
	method: string;
	path: string;
	title: string;
	isOutdated?: boolean;
}

interface Group<Item> {
	/** Not shown if empty. */
	name: string;
	items: Item[];
}

interface OperationListProps<Item> {
	groups: Group<Item>[];
	/** What a single item is called, such as "endpoint". */
	one: string;
	searchLabel: string;
	children: (item: Item) => ComponentChildren;
}

/** A list of endpoints or requests, each of which opens to show more. */
export function OperationList<Item extends Operation>({
	groups,
	one,
	searchLabel,
	children,
}: OperationListProps<Item>) {
	const [search, setSearch] = useState("");
	const [limit, setLimit] = useState(MAX_SHOWN);
	const total = countItems(groups);
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	const found = groups
		.map(({ name, items }) => ({
			name,
			items: items
				.map((item, id) => ({ item, id }))
				.filter(({ item: { method, path, title } }) => {
					const text =
						`${method} ${path} ${title} ${name}`.toLowerCase();
					return words.every((word) => text.includes(word));
				}),
		}))
		.filter(({ items }) => items.length > 0);

	let left = limit;
	const shown = found
		.map(({ name, items }) => {
			const part = items.slice(0, left);
			left -= part.length;
			return { name, items: part };
		})
		.filter(({ items }) => items.length > 0);
	const hidden = countItems(found) - countItems(shown);

	return (
		<div class="api">
			{total > SEARCH_FROM && (
				<>
					<input
						type="search"
						aria-label={searchLabel}
						placeholder={searchLabel}
						autocomplete="off"
						spellcheck={false}
						value={search}
						onInput={(event) =>
							setSearch(event.currentTarget.value)
						}
					/>
					<p class="found" role="status">
						{words.length > 0 &&
							`${formatNumber(countItems(found))} of ${formatNumber(total)} ${one}s match.`}
					</p>
				</>
			)}
			{total === 0 && <p>No {one}s are described here.</p>}
			{shown.map(({ name, items }) => (
				<section key={name}>
					{name && <h2>{name}</h2>}
					{items.map(({ item, id }) => (
						<OperationRow key={id} operation={item}>
							{() => children(item)}
						</OperationRow>
					))}
				</section>
			))}
			{hidden > 0 && (
				<button
					type="button"
					class="button more"
					onClick={() => setLimit(limit + MAX_SHOWN)}
				>
					Show {formatNumber(Math.min(hidden, MAX_SHOWN))} more
				</button>
			)}
		</div>
	);
}

const countItems = (groups: Group<unknown>[]) =>
	groups.reduce((sum, { items }) => sum + items.length, 0);

interface OperationRowProps {
	operation: Operation;
	children: () => ComponentChildren;
}

function OperationRow({ operation, children }: OperationRowProps) {
	// The details are only drawn when asked for, which keeps huge lists fast.
	const [isOpen, setIsOpen] = useState(false);
	const { method, path, title, isOutdated } = operation;
	return (
		<details
			class={isOutdated ? "outdated" : undefined}
			onToggle={(event) => setIsOpen(event.currentTarget.open)}
		>
			<summary>
				<span class="method">{method}</span>
				<code>{path}</code>
				<span class="says">
					{isOutdated && (title ? "Outdated: " : "Outdated")}
					{title}
				</span>
			</summary>
			{isOpen && children()}
		</details>
	);
}
