import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import { OperationList } from "./operations";
import type { Api, ApiEndpoint, ApiField, ApiTypePart } from "./types";

type Types = Api["types"];

export function ApiViewer({ api: { groups, types } }: { api: Api }) {
	const isPlain = groups.length === 1 && groups[0]?.name === "Other";
	return (
		<OperationList
			groups={groups.map(({ name, endpoints }) => ({
				name: isPlain ? "" : name,
				items: endpoints,
			}))}
			one="endpoint"
			searchLabel="Find an endpoint"
		>
			{(endpoint) => (
				<EndpointDetails endpoint={endpoint} types={types} />
			)}
		</OperationList>
	);
}

interface EndpointProps {
	endpoint: ApiEndpoint;
	types: Types;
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
