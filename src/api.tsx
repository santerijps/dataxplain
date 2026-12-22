import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import { formatNumber } from "./format";
import type {
	Api,
	ApiEndpoint,
	ApiField,
	ApiGroup,
	ApiTypePart,
} from "./types";

/** Shorter lists are quicker to look through than to search. */
const SEARCH_FROM = 20;

type Types = Api["types"];

export function ApiViewer({ api: { groups, types } }: { api: Api }) {
	const [search, setSearch] = useState("");
	const total = countEndpoints(groups);
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	const found = groups
		.map(({ name, endpoints }) => ({
			name,
			endpoints: endpoints.filter(({ method, path, title }) => {
				const text = `${method} ${path} ${title} ${name}`.toLowerCase();
				return words.every((word) => text.includes(word));
			}),
		}))
		.filter(({ endpoints }) => endpoints.length > 0);
	const isPlain = groups.length === 1 && groups[0]?.name === "Other";

	return (
		<div class="api">
			{total > SEARCH_FROM && (
				<>
					<input
						type="search"
						aria-label="Find an endpoint"
						placeholder="Find an endpoint"
						autocomplete="off"
						spellcheck={false}
						value={search}
						onInput={(event) =>
							setSearch(event.currentTarget.value)
						}
					/>
					<p class="found" role="status">
						{words.length > 0 &&
							`${formatNumber(countEndpoints(found))} of ${formatNumber(total)} endpoints match.`}
					</p>
				</>
			)}
			{total === 0 && <p>No endpoints are described here.</p>}
			{found.map(({ name, endpoints }) => (
				<section key={name}>
					{!isPlain && <h2>{name}</h2>}
					{endpoints.map((endpoint) => (
						<Endpoint
							key={`${endpoint.method} ${endpoint.path}`}
							endpoint={endpoint}
							types={types}
						/>
					))}
				</section>
			))}
		</div>
	);
}

const countEndpoints = (groups: ApiGroup[]) =>
	groups.reduce((sum, { endpoints }) => sum + endpoints.length, 0);

interface EndpointProps {
	endpoint: ApiEndpoint;
	types: Types;
}

function Endpoint({ endpoint, types }: EndpointProps) {
	// The details are only drawn when asked for, which keeps huge APIs fast.
	const [isOpen, setIsOpen] = useState(false);
	const { method, path, title, isOutdated } = endpoint;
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
			{isOpen && <EndpointDetails endpoint={endpoint} types={types} />}
		</details>
	);
}

function EndpointDetails({ endpoint, types }: EndpointProps) {
	const { about, signIn, parameters, send, answers } = endpoint;
	return (
		<div class="inside">
			{about && <p>{about}</p>}
			{signIn && <p class="quiet">{signIn}</p>}
			{parameters.length > 0 && (
				<>
					<h3>Parameters</h3>
					<Fields fields={parameters} types={types} />
				</>
			)}
			{send.map(({ type, formats }, i) => {
				const [only] = type;
				const fields =
					type.length === 1 && only
						? fieldsOf(only, types)
						: undefined;
				return (
					<div key={i}>
						<h3>
							Send{" "}
							{type.map(({ text, reference }, j) =>
								reference ? <code key={j}>{text}</code> : text,
							)}{" "}
							as {formats.join(" or ")}
						</h3>
						{fields ? (
							<Fields fields={fields} types={types} />
						) : (
							<TypeDetails parts={type} types={types} />
						)}
					</div>
				);
			})}
			{answers.length > 0 && (
				<>
					<h3>Answers</h3>
					<ul>
						{answers.map(({ code, name, type, note }) => (
							<Row
								key={code}
								label={
									<>
										{code && <code>{code}</code>} {name}
									</>
								}
								type={type}
								note={note}
								types={types}
							/>
						))}
					</ul>
				</>
			)}
		</div>
	);
}

const fieldsOf = ({ reference, fields }: ApiTypePart, types: Types) =>
	fields ?? (reference ? types.get(reference) : undefined);

function Fields({ fields, types }: { fields: ApiField[]; types: Types }) {
	return (
		<ul>
			{fields.map(({ name, type, note }) => (
				<Row
					key={name}
					label={<code>{name}</code>}
					type={type}
					note={note}
					types={types}
				/>
			))}
		</ul>
	);
}

interface RowProps {
	label: ComponentChildren;
	type: ApiTypePart[];
	note: string;
	types: Types;
}

function Row({ label, type, note, types }: RowProps) {
	const [opened, setOpened] = useState<ApiTypePart>();
	const id = useId();
	return (
		<li>
			<div class="field">
				<div>{label}</div>
				<div class="quiet">
					<TypeParts
						parts={type}
						types={types}
						opened={opened}
						onOpen={setOpened}
						controls={id}
					/>
				</div>
				<div>{note}</div>
			</div>
			<Opened id={id} part={opened} types={types} />
		</li>
	);
}

/** For a type that isn't simply one object, such as a list of them. */
function TypeDetails({ parts, types }: { parts: ApiTypePart[]; types: Types }) {
	const [opened, setOpened] = useState<ApiTypePart>();
	const id = useId();
	if (!parts.some((part) => fieldsOf(part, types))) return null;
	return (
		<>
			<p class="quiet">
				<TypeParts
					parts={parts}
					types={types}
					opened={opened}
					onOpen={setOpened}
					controls={id}
				/>
			</p>
			<Opened id={id} part={opened} types={types} />
		</>
	);
}

interface TypePartsProps {
	parts: ApiTypePart[];
	types: Types;
	opened: ApiTypePart | undefined;
	onOpen: (part: ApiTypePart | undefined) => void;
	controls: string;
}

function TypeParts({ parts, types, opened, onOpen, controls }: TypePartsProps) {
	return (
		<>
			{parts.map((part, i) =>
				fieldsOf(part, types) ? (
					<button
						key={i}
						type="button"
						class={part.reference ? "type named" : "type"}
						aria-expanded={part === opened}
						aria-controls={controls}
						onClick={() =>
							onOpen(part === opened ? undefined : part)
						}
					>
						{part.text}
					</button>
				) : (
					part.text
				),
			)}
		</>
	);
}

interface OpenedProps {
	id: string;
	part: ApiTypePart | undefined;
	types: Types;
}

function Opened({ id, part, types }: OpenedProps) {
	const fields = part && fieldsOf(part, types);
	return (
		<div id={id} class={fields ? "nested" : undefined}>
			{fields && <Fields fields={fields} types={types} />}
		</div>
	);
}
