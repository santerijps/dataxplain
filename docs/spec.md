# Dataxplain: v1 spec

Status: plan agreed 2026-12-22. Redesigned 2026-12-24, see [Screens](#screens).

## Problem

Developers and people in software projects often copy opaque data and want to know right
away what it is and what is in it, without choosing a tool first or sending secrets to
someone else's server.

**Success for v1:** open the page, paste, and get the right answer with no clicks.

## Scope

| Type       | Facts shown (besides size and lines)                                                |
| ---------- | ----------------------------------------------------------------------------------- |
| JSON       | Properties, nesting depth, array lengths, value types                               |
| YAML       | Same as JSON, plus number of documents                                              |
| TOML       | Same as JSON, plus number of tables                                                 |
| XML        | Root element, elements, attributes, depth, namespaces                               |
| CSV / TSV  | Rows, columns, delimiter, type and blanks per column                                |
| JWT        | Algorithm, claims in plain words, issued and expiry times, "signature not verified" |
| Base64     | Encoded and decoded size, then the decoded content explained                        |
| Plain text | Characters, words, lines                                                            |

For every type:

- Automatic detection, with a manual type picker always available.
- Formatted, highlighted view with a copy button.
- Errors that point to the line.

Input:

- **Pasting explains immediately**, with no button to press, whether by keyboard, menu or the Paste
  button. It works anywhere on the page, including on a result, where it replaces the data. If the
  box already has typed text, the paste goes in at the cursor and the whole box is explained.
- **Dropping or choosing a file** also explains immediately.
- **Typing never triggers an explanation by itself.** An Explain button appears once there is text;
  Ctrl+Enter (Cmd+Enter on Mac) does the same.

## Screens

- **Start:** a box to paste into, with a few invented examples to try.
- **Result:** the answer as one big sentence across the top, with the type picker above it. Below, the
  explanation is on the left and the formatted data on the right, always visible. Each side scrolls on
  its own, so a long file never stretches the page.
- **Tabs** above the explanation switch it to the other formats, or to a token's payload and header.
- **Your data** shows CSV as a table, a JWT split into its three parts, and Base64 decoded. If there is a
  mistake, its line is marked.
- On small screens the data comes first, in a short box, and the page scrolls as usual.

## Conversion

Conversion between JSON, YAML, TOML and CSV, listing anything that is lost or changed. When a
conversion is impossible (for example a top-level list to TOML), say why.

- Numbers keep every digit, and names keep their order. The exception is TOML input, whose reader
  rounds very long decimals and cuts times to milliseconds; both are reported.
  It also moves names that are whole numbers to the front, which means nothing in TOML.
- To CSV: nested objects become columns such as `address.city`, and lists become JSON in a cell.
- From CSV: a column becomes numbers, or true and false, only if every filled cell is one. Codes
  with leading zeros and numbers longer than 15 digits stay text.

Offline: everything works without a connection after the first visit. A new version is fetched in the
background and shows after the next refresh.

Size targets: instant up to about 1 MB, usable up to about 10 MB with reduced highlighting.

## Non-goals for v1

- Programming languages, including HTML, CSS and JS. HTML that is well-formed XML works as XML;
  otherwise it is plain text.
- History or any storage of pasted content. Only settings are remembered.
- Accounts, a backend, analytics or AI-written explanations.
- Editing, JWT signature checks, converting XML.

After v1: OpenAPI specs and `.http` / `.rest` files. Both are done, see below.

## OpenAPI

JSON or YAML that is an OpenAPI 3 or Swagger 2.0 spec is recognised as one, and can still be read as
plain JSON or YAML.

- Summary: version, number of endpoints and data types, addresses, and ways to sign in.
- Endpoints, listed after the summary and grouped as in the spec. Each opens to show its parameters, what to send and the answers.
  Types open in place. A search appears above 20 endpoints.
- "Worth fixing" only lists what is certainly wrong: types and ways to sign in that aren't defined,
  path parameters that aren't described, and repeated operation IDs.
- Definitions in other files are named, never fetched, and requests are never sent, because nothing
  may leave the browser.
- Not shown: examples, response headers, callbacks and links. They are in the YAML and JSON views.

## HTTP files

Files with requests, in the styles of VS Code's REST Client and JetBrains, are recognised as one.

- Requests, each of which opens to show its address, headers and what it sends. Variables that are set
  in the file are filled in.
- Variables, with their value or where it comes from. One that isn't set isn't a mistake, because it
  often comes from a separate settings file.
- "Before you share this" names the lines with written-out passwords, tokens and keys. It can miss
  some, and doesn't repeat them.
- Scripts are mentioned, but not explained. Requests are never sent.
- Recognised from a method and an address, with headers, a version, variables or `###` around them.
  Logs and prose that mention requests stay plain text.

## Key decisions

| Decision                                                                    | Why                                                                         |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Browser only, with a content security policy blocking outside requests      | Enforces the promise that pasted data stays in the browser                  |
| Start the worker from a blob address                                        | Otherwise the security policy doesn't apply to the code that reads the data |
| Parse in a web worker                                                       | The page stays responsive with large pastes                                 |
| Load each parser on demand                                                  | Keeps the first load tiny                                                   |
| Format JSON and XML from their original text; show YAML and TOML as written | Rewriting can round large numbers, drop comments or change values           |
| Strict detection, falling back to plain text                                | A confident wrong answer is the worst outcome                               |
| Save the app for offline use on the first visit, checking every file's hash | A deployment caught halfway can't leave a broken copy behind                |
| Keep the previous version's saved files after an update                     | A refresh is enough to update, and tabs that are open keep working          |
| System fonts                                                                | No font download, no layout shift                                           |

## Stack

- Bun 1.5, TypeScript, Preact, vanilla CSS. No server, no database.
- `js-yaml` and `smol-toml`, each loaded on demand. JSON, XML, CSV, JWT, Base64 and highlighting
  are our own code. (Milestone 2 replaced `yaml` with `js-yaml`, which is about 7 times faster, and
  dropped `papaparse` and `fast-xml-parser`, which weren't needed.)
- GitHub Pages for hosting, with a service worker for offline use.
- `localStorage` for settings only, with keys prefixed `dataxplain:`.

## CI and deployment

One GitHub Actions workflow checks (`fmt`, `lint`, `check`, `test`), builds and deploys.

| Trigger                            | Check and build | Deploy         |
| ---------------------------------- | --------------- | -------------- |
| Push to `main`                     | Yes             | Yes            |
| Pull request                       | Yes             | No             |
| Run manually (`workflow_dispatch`) | Yes             | Yes, on `main` |

- The deploy job must accept manual runs, not only `push` events. A manual run on another branch
  only checks and builds.
- Pull request runs must not cancel a deployment in progress, so concurrency is grouped per ref.

## Quality bar

- WCAG 2.2 A and AA, fully keyboard operable, light and dark themes, reduced motion respected.
- Mobile, tablet and desktop layouts.
- LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1.

## Milestones

1. **Detector, JSON, JWT and Base64, live on GitHub Pages.** Done when at least 50 realistic
   samples are detected correctly and the workflow deploys both on push and manually.
2. **YAML, TOML, XML and CSV.** Done when every type in the scope table works, including errors.
3. **Conversion.** Done when round trips are tested and every loss is reported.
4. **Finishing.** Done when offline use, 10 MB pastes, accessibility and mobile are all checked.
