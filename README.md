# Dataxplain

Paste some data and see right away what it is and what's in it. Everything happens in your
browser: nothing you paste is uploaded or saved.

Understands JSON, YAML, TOML, XML, CSV, JWT, Base64 and plain text. JSON, YAML, TOML and CSV can be
converted to each other, with a list of anything that changes. OpenAPI specs are shown as a list of
endpoints, and `.http` / `.rest` files as a list of requests, explained in plain words. After the first visit it also works
without a connection.

See [docs/spec.md](docs/spec.md) for the plan and
[docs/design](docs/design/index.html) for the first version of the screens, since redesigned.

## Development

Needs [Bun](https://bun.com) 1.5 or later.

```bash
bun install
bun run dev
```

| Command         | What it does                 |
| --------------- | ---------------------------- |
| `bun fmt`       | Formats the code             |
| `bun lint`      | Lints the code               |
| `bun check`     | Checks the types             |
| `bun test`      | Runs the tests               |
| `bun run build` | Builds the site into `dist/` |

## Deployment

The **Build and deploy to GitHub Pages** workflow deploys every push to `main`. To run it by
hand, open the **Actions** tab, choose the workflow and select **Run workflow**. Pull requests and
runs on other branches only check and build.

This needs **Settings → Pages → Source** set to **GitHub Actions** once.

## Search engines and AI assistants

`src/index.html` holds the title, description, structured data and a summary for visitors without JavaScript.
`public/` holds `robots.txt`, `sitemap.xml` and `llms.txt`, which the build copies into `dist/`. Update them
when what the app does changes. Crawlers read `robots.txt` only at the root of a domain, so on
`santerijps.github.io/<project>/` it has no effect.
