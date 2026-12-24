import type { Fact, Section } from "./types";

export function Sections({ sections }: { sections: Section[] }) {
	return sections.map((section) => (
		<section key={section.title}>
			<h2>{section.title}</h2>
			<SectionBody section={section} />
		</section>
	));
}

function SectionBody({ section }: { section: Section }) {
	switch (section.kind) {
		// The bar of a lifetime is shown with the headline.
		case "facts":
		case "lifetime":
			return <Facts facts={section.facts} />;
		case "columns":
			return (
				<table class="columns">
					<thead>
						<tr>
							<th scope="col">Name</th>
							<th scope="col">Type</th>
							<th scope="col">Blank</th>
						</tr>
					</thead>
					<tbody>
						{section.columns.map(({ name, type, blank }, i) => (
							<tr key={i}>
								<td>
									<code>{name}</code>
								</td>
								<td>{type}</td>
								<td>{blank}</td>
							</tr>
						))}
						{section.more > 0 && (
							<tr>
								<td colSpan={3}>And {section.more} more</td>
							</tr>
						)}
					</tbody>
				</table>
			);
		case "fixes":
			return (
				<ul class="fixes">
					{section.fixes.map(({ name, text }) => (
						<li key={name + text}>
							<code>{name}</code> {text}
						</li>
					))}
					{section.more > 0 && <li>And {section.more} more.</li>}
				</ul>
			);
		case "note":
			return (
				<p class="note">
					<b>{section.strong}</b> {section.text}
				</p>
			);
		case "problem":
			return (
				<div class="problem">
					<p>
						<b>{section.strong}</b> {section.text}
					</p>
					{section.excerpt && (
						<code>
							{section.excerpt[0]}
							<mark>{section.excerpt[1]}</mark>
							{section.excerpt[2]}
						</code>
					)}
				</div>
			);
	}
}

function Facts({ facts }: { facts: Fact[] }) {
	return (
		<dl>
			{facts.map(({ label, value, raw, note, isName, isCode }) => (
				<div key={raw ?? label}>
					<dt>{isName ? <code>{label}</code> : label}</dt>
					<dd>{isCode ? <code>{value}</code> : value}</dd>
					{raw && (
						<dd class="quiet">
							<code>{raw}</code>
						</dd>
					)}
					{note && <dd class="quiet">{note}</dd>}
				</div>
			))}
		</dl>
	);
}
