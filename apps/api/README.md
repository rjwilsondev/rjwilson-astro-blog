# Edge API (`@rjwilson/api`)

Cloudflare Worker for `api.rjwilson.dev`. The Astro site stays on Cloudflare Pages. This package is the shared backend for comments (#50), contact (#49), reactions (#53), and page views (#51). It ships the plumbing and no feature behavior.

Do not deploy this Worker, create the remote D1 database, or change production secrets from a feature branch. The `database_id` in `wrangler.jsonc` is a placeholder so a deploy cannot auto-provision a database. GitHub Actions deploys Pages only.

## Local commands

From the repo root, with the Node version in `.nvmrc`:

```sh
npm install
npm run dev -w @rjwilson/api          # wrangler dev --local, http://localhost:8787
npm test -w @rjwilson/api
npm run typecheck -w @rjwilson/api
npm run check:migrations -w @rjwilson/api
npm run build -w @rjwilson/api        # wrangler deploy --dry-run
```

`astro dev` stays on port 4321. CORS allows `https://rjwilson.dev`, `http://localhost:4321`, and `http://127.0.0.1:4321`. In `ENVIRONMENT=development` it also allows port 8787.

Copy `.dev.vars.example` to `.dev.vars` for local secrets. `.dev.vars` is gitignored. Wrangler reads it from this directory.

Apply the local database (a SQLite file under `.wrangler/`, not the remote database):

```sh
npx wrangler d1 migrations apply blog-db --local
```

A lower-numbered file added after a higher one has already been applied still applies. That was checked locally: `0200` applied first, then `0100` applied cleanly. Gaps inside a range are allowed. Wrangler orders files by the zero-padded name.

After changing `wrangler.jsonc`, regenerate types:

```sh
npm run cf-typegen -w @rjwilson/api
```

Commit `worker-configuration.d.ts`. It is generated. Do not hand-edit it, and do not add a second `Env` interface.

## File layout

```text
apps/api/
├── migrations/                 # one folder, reserved number ranges
├── scripts/check-migrations.mjs
├── src/
│   ├── index.ts                # fetch + scheduled entry
│   ├── app.ts                  # Hono composition root
│   ├── scheduled.ts            # daily job list, one function per feature
│   ├── routes/                 # one router file per feature, mounted in routes/index.ts
│   ├── middleware/             # cors, body limit, validate, access, turnstile, ratelimit
│   ├── ports/repositories.ts   # storage-neutral repository interfaces
│   ├── adapters/d1/            # D1 adapters (SQL lands with each feature)
│   ├── adapters/memory/        # in-memory fakes for tests
│   └── lib/                    # visitor request adapter, mailer, profanity, errors
└── wrangler.jsonc
```

`packages/shared` (`@rjwilson/shared`) holds the pieces both sides can import: error codes, Zod schemas, the post slug, domain types, and the visitor-id helper. It does not import Hono, Astro, or Cloudflare types.

## What a feature branch owns

Change only the feature's own files. A shared-module change is a separate small PR.

| Feature          | Route file                | Scheduled function   | Migration numbers | D1 adapter                           | Memory adapter                           |
| ---------------- | ------------------------- | -------------------- | ----------------- | ------------------------------------ | ---------------------------------------- |
| Comments (#50)   | `src/routes/comments.ts`  | `commentsScheduled`  | `0100-0199`       | `adapters/d1/comment-repository.ts`  | `adapters/memory/comment-repository.ts`  |
| Contact (#49)    | `src/routes/contact.ts`   | `contactScheduled`   | `0200-0299`       | `adapters/d1/contact-repository.ts`  | `adapters/memory/contact-repository.ts`  |
| Reactions (#53)  | `src/routes/reactions.ts` | `reactionsScheduled` | `0300-0399`       | `adapters/d1/reaction-repository.ts` | `adapters/memory/reaction-repository.ts` |
| Page views (#51) | `src/routes/views.ts`     | `viewsScheduled`     | `0400-0499`       | `adapters/d1/view-repository.ts`     | `adapters/memory/view-repository.ts`     |

`src/routes/index.ts` already mounts each router at `/api/v1`. Leave that file alone. `src/scheduled.ts` already calls each scheduled function. Foundation numbers `0001-0099` and cross-feature numbers `0900-0999` stay with the foundation owner.

Stubs answer `501` with `not_implemented`. Replace the stub handlers. Keep the paths below unless the feature HLD changes them.

| Method            | Path                                      |
| ----------------- | ----------------------------------------- |
| `GET`             | `/api/v1/health`                          |
| `GET`, `POST`     | `/api/v1/posts/:slug/comments`            |
| `GET`             | `/api/v1/admin/comments`                  |
| `PATCH`, `DELETE` | `/api/v1/admin/comments/:id`              |
| `POST`            | `/api/v1/contact`                         |
| `GET`             | `/api/v1/admin/contact`                   |
| `PATCH`           | `/api/v1/admin/contact/:id`               |
| `GET`, `POST`     | `/api/v1/reactions`                       |
| `GET`             | `/api/v1/views` and `/api/v1/views/:slug` |
| `POST`            | `/api/v1/views/:slug`                     |
| `GET`             | `/api/v1/admin/session`                   |

`GET /api/v1/admin/session` is the Access probe. It returns `{ ok: true, email }` after the JWT check.

## HTTP contract

- Base path `/api/v1`. JSON in and out.
- Errors are `{ "error": { "code", "message", "details"? } }`. Codes live in `@rjwilson/shared` (`errorCodes`). `details` is `{ path, message }[]` and is present on validation failures.
- Request bodies are limited to 16 KB.
- CORS allow-list comes from `ALLOWED_ORIGINS`. Credentials are off. There are no cookies. Preflight `Access-Control-Max-Age` is 86400.
- Public, non-personalized GETs should set `Cache-Control` to the `PUBLIC_CACHE_CONTROL` constant (`public, max-age=30, stale-while-revalidate=30`). Health uses `no-store`. Do not cache a response that depends on the visitor.
- `POST /api/v1/views/:slug` returns `503` `service_unavailable` when `VIEWS_ENABLED` is not the string `"true"`. Keep that check when replacing the stub.
- Unknown routes return `404` `not_found`.

Validate a JSON body with `jsonBody(schema)` from `src/middleware/validate.ts`. Schemas that already exist in `@rjwilson/shared`:

- `postSlugSchema` — blog collection id, the key shared by comments, reactions, and views
- `contactSubmissionSchema`
- `newCommentSchema`
- `reactionToggleSchema`
- `healthResponseSchema`
- `apiErrorSchema`

`zValidator` is wired for Zod 4.5+.

## Repository interfaces

`Repositories` is built in `app.ts` from `env.DB` and stored on the Hono context. Read it with `repositories(c)` from `src/lib/repos.ts`. Services depend on the interfaces in `src/ports/repositories.ts`, not on D1 types.

| Interface                     | Methods                                                         |
| ----------------------------- | --------------------------------------------------------------- |
| `CommentRepository`           | `listApproved`, `listByStatus`, `insert`, `setStatus`, `delete` |
| `ContactSubmissionRepository` | `insert`, `list`, `setStatus`, `markEmailStatus`                |
| `ReactionRepository`          | `counts`, `kindsForVisitor`, `toggle`                           |
| `ViewCounterRepository`       | `get`, `getMany`, `record`, `purgeDailyUniquesBefore`           |

`listApproved` returns a public comment and does not include `authorEmail`. Admin reads use `AdminComment`.

D1 adapter methods reject until the feature adds SQL. The memory adapters are the behavioral stand-in for tests. `createMemoryRepositories()` builds a full set. Use `db.batch()` for multi-statement writes. Index every column used in `WHERE` or `ORDER BY`. Migrations are forward-only: add a new file, never edit an applied one.

`Mailer` and `ResendMailer` are in `src/lib/mailer.ts`. `MemoryMailer` records messages for tests. `ProfanityFilter` in `src/lib/profanity.ts` allows every string until comments supplies the word list.

## Visitor key

`@rjwilson/shared` owns the visitor module. There is no cookie.

- `readOrCreateVisitorId()` stores a random UUID in `localStorage` under `rjwilson.visitor-id`.
- The browser sends it as `x-visitor-id` (`VISITOR_ID_HEADER`).
- `visitorKeyFromRequest()` in `src/lib/visitor.ts` returns a 32-character HMAC-SHA-256 hex digest keyed with `VISITOR_HASH_SECRET`. Store that digest, never the raw id or IP.
- A missing or invalid id falls back to IP + User-Agent + UTC date, so the fallback changes every UTC day.
- Rotating `VISITOR_HASH_SECRET` resets every visitor. Do that only if the secret leaks.

## Middleware

| Module                     | Behavior                                                                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `middleware/cors.ts`       | Allow-list from `ALLOWED_ORIGINS`. No credentials.                                                                                                                                                                                          |
| `middleware/body-limit.ts` | 16 KB, then `payload_too_large`.                                                                                                                                                                                                            |
| `middleware/validate.ts`   | `jsonBody(schema)` returns `validation_error` and field `details`.                                                                                                                                                                          |
| `middleware/access.ts`     | On `/api/v1/admin/*`, verifies the `Cf-Access-Jwt-Assertion` header with `jose` against `https://<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs`. Checks issuer, audience, and expiry. Missing, expired, wrong `aud`, and wrong `iss` are `401`. |
| `middleware/turnstile.ts`  | `verifyTurnstileToken()` calls Siteverify. `assertTurnstile()` maps a bad token to `403` `turnstile_failed`.                                                                                                                                |
| `middleware/ratelimit.ts`  | `rateLimit("RL_WRITE" \| "RL_ADMIN")` keys the binding by client IP. A missing binding allows the request and reports `enforced: false`, so local dev and unit tests still run.                                                             |

Access bypass is off unless both `ENVIRONMENT` is `development` and `ACCESS_DEV_BYPASS` is `"true"`. Production vars set the bypass to `"false"`. There is no `ADMIN_TOKEN`.

Feature write routes should add `rateLimit("RL_WRITE")` themselves. Admin routes should add `rateLimit("RL_ADMIN")`. The foundation does not rate-limit health.

The daily cron is `0 3 * * *` UTC. `runScheduled` calls the four feature functions, which are empty. Deletes count as D1 rows written, so keep each run small.

## Bindings and config

| Name                   | Kind                        | Notes                                                                          |
| ---------------------- | --------------------------- | ------------------------------------------------------------------------------ |
| `DB`                   | D1 `blog-db`                | One database for every feature. Replace `database_id` before the first deploy. |
| `RL_WRITE`             | Rate limit namespace `1001` | 20 requests / 60 seconds, per location.                                        |
| `RL_ADMIN`             | Rate limit namespace `1002` | 60 requests / 60 seconds, per location.                                        |
| `TURNSTILE_SECRET_KEY` | secret                      | Siteverify. `wrangler secret put`.                                             |
| `VISITOR_HASH_SECRET`  | secret                      | Visitor HMAC.                                                                  |
| `RESEND_API_KEY`       | secret                      | Contact mail. Sending access only.                                             |
| `ALLOWED_ORIGINS`      | var                         | Comma-separated origins.                                                       |
| `ACCESS_TEAM_DOMAIN`   | var                         | Team hostname, no scheme. Example: `rjwilson.cloudflareaccess.com`.            |
| `ACCESS_AUD`           | var                         | Access application AUD tag.                                                    |
| `ACCESS_DEV_BYPASS`    | var                         | `"true"` only in local development.                                            |
| `ENVIRONMENT`          | var                         | `production` in `wrangler.jsonc`.                                              |
| `VIEWS_ENABLED`        | var                         | Page-view writes run only when this is `"true"`.                               |

`PUBLIC_API_BASE_URL` defaults to `https://api.rjwilson.dev` (`DEFAULT_API_BASE_URL` in `@rjwilson/shared`). `PUBLIC_TURNSTILE_SITE_KEY` belongs in the Astro build when a widget needs it. Neither is a Worker secret.

Workers Cache is enabled (`cache.enabled`). Free-plan availability was not confirmed in the foundation HLD; check `Cf-Cache-Status` on the first real deploy. Rate Limiting is configured the same way and is enforced only when the binding exists.

## Migration check

Files are `NNNN_snake_case.sql`.

| Range       | Owner                                                                 |
| ----------- | --------------------------------------------------------------------- |
| `0001-0099` | Foundation. `0001_foundation_baseline.sql` creates `foundation_meta`. |
| `0100-0199` | Comments                                                              |
| `0200-0299` | Contact                                                               |
| `0300-0399` | Reactions                                                             |
| `0400-0499` | Page views                                                            |
| `0900-0999` | Cross-feature changes                                                 |

`node scripts/check-migrations.mjs` fails on a bad name, a duplicate number, or a number outside those ranges. CI also runs it with `--against origin/main`, which fails if an existing migration is edited, deleted, or renamed. Apply remote migrations by hand or from a later `main` workflow, after tests pass:

```sh
npx wrangler d1 migrations apply blog-db --remote
```

That command is not part of CI yet.

## First production setup

These are dashboard and CLI steps for Ryan. They are not part of this PR.

1. `npx wrangler d1 create blog-db`, then put the printed id in `database_id`.
2. Confirm the API token used by GitHub Actions can edit Workers and D1.
3. `npx wrangler secret put` for `TURNSTILE_SECRET_KEY`, `VISITOR_HASH_SECRET`, and `RESEND_API_KEY`.
4. Create the Turnstile widget and set `PUBLIC_TURNSTILE_SITE_KEY` on the site.
5. Enable Zero Trust (Free). Create a self-hosted Access application for the admin paths on `api.rjwilson.dev`. Set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`.
6. Deploy with `npx wrangler deploy` from `apps/api`. The custom domain route creates `api.rjwilson.dev`. `workers.dev` is off.
7. Apply migrations with `--remote` before the deploy that needs them.
8. Add a Cloudflare usage notification. The static site is unaffected if the Worker hits the daily request cap.

`wrangler deploy --dry-run` only bundles. It does not create the hostname or the database.
