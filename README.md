# rjwilson.dev

Static site for [rjwilson.dev](https://rjwilson.dev). Astro builds it, and GitHub Actions deploys the output to Cloudflare Pages. The Pages project is not connected to Git; Actions is the deploy path.

The repo is an npm workspaces monorepo run by Turborepo. The site is `apps/web` and still deploys to Cloudflare Pages. The edge API is a separate Worker in `apps/api`, aimed at `api.rjwilson.dev`. Shared request types live in `packages/shared`. The Worker contract, local commands, and the rules for feature branches are in [apps/api/README.md](apps/api/README.md).

## Layout

```text
.
├── apps/
│   ├── api/          # @rjwilson/api — Cloudflare Worker
│   └── web/          # @rjwilson/web — the Astro site
├── packages/
│   └── shared/       # @rjwilson/shared — types and Zod schemas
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

| Command                    | Action                                                                 |
| :------------------------- | :--------------------------------------------------------------------- |
| `npm run dev`              | Dev server for the site at `localhost:4321`                            |
| `npm run build`            | Build every workspace, including a Worker dry-run                      |
| `npm test`                 | Site tests and the API / shared Vitest suites                          |
| `npm run typecheck`        | `astro check` plus `tsc` for the API and shared package                |
| `npm run lint`             | `tsc --noEmit` for the API and shared package                          |
| `npm run check:migrations` | Check D1 migration names and reserved ranges                           |
| `npm run check:budget`     | Check built page bytes against the budget                              |
| `npm run format:check`     | Prettier check once, from the root                                     |
| `npm run deploy`           | Build, then deploy `apps/web/dist` to Pages project `rjwilsondev-blog` |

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

That job uses the existing `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. `npm run deploy` runs the same upload locally when those credentials are in the environment. It does not deploy the API Worker. See [apps/api/README.md](apps/api/README.md) before the first `wrangler deploy` from `apps/api`.

`apps/web/wrangler.toml` sets `pages_build_output_dir` to `./dist` for commands run from `apps/web`.
