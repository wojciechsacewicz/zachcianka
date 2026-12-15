# Host Zachcianka on Cloudflare

One Worker serves the web app and API. Its `DB` binding points to D1. Keep the checked-in Wrangler config unchanged.

## Try it locally

From the repository root, with the [development tools](setup.md) installed, run

```sh
bun install --frozen-lockfile
bun run db:migrate:local
bun run build
bun run preview
```

Preview runs Wrangler locally with the built assets. The checked-in D1 UUID is a placeholder for local state. No Cloudflare credentials or domain are needed. Rebuild after changing the web app.

## Prepare production

1. Choose a hostname dedicated to the app in an active Cloudflare zone, such as `lists.example.test`. Check that the Worker name `zachcianka-app` is available in your account or already belongs to this deployment.
2. Create a D1 database named `zachcianka-prod` in the same account. Copy its UUID and the account ID.
3. Create a Cloudflare API token scoped to that account and zone with permission to deploy Workers, manage the custom domain and apply D1 migrations.

## Deploy with GitHub Actions

`.github/workflows/deploy.yml` deploys after CI passes on `main`. It only runs in the repository whose numeric ID it names, so a fork never deploys anything, and it reads its secrets from a GitHub environment that only `main` can use. To deploy your own copy:

1. Find your repository ID with `gh api repos/OWNER/REPO --jq .id` and put it in the `if:` line of the deploy job.
2. In **Settings → Environments**, create `production`. Under **Deployment branches and tags**, allow only `main`.
3. Add these to the `production` environment, not to repository secrets.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `CLOUDFLARE_API_TOKEN` | Deployment token |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | 32 hexadecimal characters |
| Secret | `ZACHCIANKA_DATABASE_ID` | D1 UUID |
| Variable | `ZACHCIANKA_DOMAIN` | Hostname only, without scheme, port or path |
| Variable | `VAPID_SUBJECT` | Optional HTTPS contact URL or `mailto:` address. Defaults to the app’s HTTPS origin. |
| Variable | `ZACHCIANKA_DEPLOY_ENABLED` | `true` when ready to deploy, as a repository variable |

4. Protect `main` with a ruleset: require a pull request and the `verify` and `browser` checks, and block force pushes and deletion.
5. In **Settings → Actions → General**, require approval for workflows from all outside collaborators.

The workflow builds the app with its HTTPS origin, records a D1 recovery point, applies migrations from `apps/api/migrations`, deploys the Worker and checks `/api/health`.

Each layer stops something different. The repository ID keeps forks from trying. The environment is enforced by GitHub, so a workflow pushed to another branch cannot read the token. Pull requests from forks never receive secrets. Scope the Cloudflare token to this account, its Workers, D1 and this zone, so a leaked token can do as little as possible.

## Deploy from your machine

You can also deploy from a trusted machine with the same settings in your shell environment, not in a file inside the checkout.

```sh
bun install --frozen-lockfile
bun run check
bun run build
bun run check:release apps/web/dist
bun scripts/cloudflare.ts d1 time-travel info zachcianka-prod
bun run db:migrate:remote
bun run deploy
curl --fail "https://$ZACHCIANKA_DOMAIN/api/health"
```

## Before you open registration

Anyone who can reach your deployment can create an account. Zachcianka limits sign-ups, sign-in attempts, invitations, friend requests and uploads per account and address. For a public instance, also add a generous Cloudflare rate-limiting rule per IP for `/api/*`, `/oauth/*` and `/mcp`. Leave Bot Fight Mode off: it can't be bypassed on the Free plan and it challenges MCP clients such as ChatGPT, which then fail to connect.

Photos are stored in D1. The Free plan caps a database at 500 MB, so the default photo quota is 15 MiB per owner and 300 MiB overall. On a paid plan you can raise `storageLimits` in `apps/api/src/storage.ts`.

## Production Wrangler commands

Use the helper from the repository root with the same account ID, D1 UUID, hostname and token in your shell environment. For example, to inspect pending migrations, run

```sh
bun scripts/cloudflare.ts d1 migrations list DB --remote
```

The helper validates the settings, creates `apps/web/wrangler.production.jsonc` for one command and removes it on exit. It refuses to overwrite an existing file. If an interrupted run leaves one behind, check that no deployment is active before removing it. Keep the generated file and credentials out of Git.

## Optional Web Push

After the first deployment, run `bun run --cwd apps/api push:setup` with the production environment set. This generates and stores both VAPID keys together when neither exists. If you already have a pair, use the commands below and paste each key at its prompt.

```sh
bun scripts/cloudflare.ts secret put VAPID_PUBLIC_KEY
bun scripts/cloudflare.ts secret put VAPID_PRIVATE_KEY
```

Keep the pair stable across deployments. Push stays disabled until both keys and a subject are available. For local push testing, copy `apps/web/.dev.vars.example` to `apps/web/.dev.vars` and fill in a separate test key pair.
