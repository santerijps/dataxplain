import { findLines } from "./lines";
import { OperationList } from "./operations";
import type { RequestInfo, RequestItem } from "./types";
import { Viewer } from "./viewer";

export function RequestsList({ requests }: { requests: RequestInfo[] }) {
	return (
		<OperationList
			groups={[{ name: "", items: requests }]}
			one="request"
			searchLabel="Find a request"
		>
			{(request) => <RequestDetails request={request} />}
		</OperationList>
	);
}

function RequestDetails({ request }: { request: RequestInfo }) {
	const { about, address, query, headers, sends, form, body } = request;
	return (
		<div class="inside">
			{about && <p>{about}</p>}
			{request.isCurl ? (
				<p>This is a curl command, which isn't explained further.</p>
			) : (
				<p>
					Goes to <code>{address}</code>
				</p>
			)}
			{request.before && (
				<>
					<h3>Before sending</h3>
					<p>{request.before}</p>
				</>
			)}
			<Items title="In the address" items={query} />
			<Items title="Headers" items={headers} />
			{form.length > 0 ? (
				<Items title={sends} items={form} />
			) : (
				sends && <h3>{sends}</h3>
			)}
			{body && (
				<Viewer
					output={{ ...body, lineStarts: findLines(body.text) }}
				/>
			)}
			{request.after && (
				<>
					<h3>Afterwards</h3>
					<p>{request.after}</p>
				</>
			)}
		</div>
	);
}

function Items({ title, items }: { title: string; items: RequestItem[] }) {
	if (items.length === 0) return null;
	return (
		<>
			<h3>{title}</h3>
			<ul>
				{items.map(({ name, value, note }, i) => (
					<li key={i}>
						<div class="field">
							<div>
								<code>{name}</code>
							</div>
							<div class="quiet">
								{value
									.split(/(\{\{.*?\}\})/)
									.map((part, j) =>
										j % 2 === 1 ? (
											<code key={j}>{part}</code>
										) : (
											part
										),
									)}
							</div>
							<div>{note}</div>
						</div>
					</li>
				))}
			</ul>
		</>
	);
}
