# rjwilson.dev

Static site for [rjwilson.dev](https://rjwilson.dev). Astro builds it, and GitHub Actions deploys the output to Cloudflare Pages. The Pages project is not connected to Git; Actions is the deploy path.

The repo is an npm workspaces monorepo run by Turborepo. The site is `apps/web`. `packages/` is reserved for code shared by the site and a future Worker at `apps/api` (a comments package, for example). It is empty for now. This repo does not contain that Worker yet.

## Layout

```text
.
├── apps/
│   └── web/          # @rjwilson/web — the Astro site
├── packages/         # shared code later; empty today
├── package.json      # workspaces and root scripts
├── package-lock.json # one lockfile for every workspace
└── turbo.json
```

## Install

Use the Node version in `.nvmrc` (26). From the repo root:

```sh
npm install
```

Install from the root only. The lockfile covers every workspace.

## Commands

Run these from the repo root. Turborepo runs the matching script in each workspace.

| Command                | Action                                                                 |
| :--------------------- | :--------------------------------------------------------------------- |
| `npm run dev`          | Dev server for the site at `localhost:4321`                            |
| `npm run build`        | Type-check and build the site to `apps/web/dist/`                      |
| `npm test`             | Run the site's `node --test` suite                                     |
| `npm run lint`         | Run lint tasks (none today; reserved for a later `apps/api`)           |
| `npm run format:check` | Prettier check once, from the root                                     |
| `npm run deploy`       | Build, then deploy `apps/web/dist` to Pages project `rjwilsondev-blog` |

The same site scripts can be aimed at that workspace:

```sh
npm run dev -w @rjwilson/web
npm run build -w @rjwilson/web
npm test -w @rjwilson/web
npm run preview -w @rjwilson/web
```

Keep `format:check` at the root. Prettier started inside `apps/web` does not use the root `.gitignore`, so it checks `dist/`.

## Deploy

Pushes to `main` deploy from GitHub Actions (environment `Prod`) with:

```sh
npx wrangler pages deploy apps/web/dist --project-name rjwilsondev-blog
```

That job uses the existing `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. `npm run deploy` runs the same upload locally when those credentials are in the environment.

`apps/web/wrangler.toml` sets `pages_build_output_dir` to `./dist` for commands run from `apps/web`.
