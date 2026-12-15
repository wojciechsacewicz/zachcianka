# Develop Zachcianka

Use Git, the Node version in `.nvmrc` and Bun 1.4.5. Bun owns the workspace and lockfile. Run commands from the repository root.

```sh
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev
```

Open the loopback address printed by Vite. Expect a sign-in screen in a fresh browser. Use made-up local credentials to create a list, add a wish and reload. The wish should persist. Local migrations write to Wrangler's local D1 state. No production credentials are needed. For a production-style local preview, run `bun run build` then `bun run preview`.

## Verify

```sh
bun run check
bun run test:e2e
```

`bun run check` looks for secrets, foreign lockfiles and script quality, then runs lint, type checks, unused-code checks, tests and a web build. `bun run test:e2e` installs Playwright's Chromium on first run, builds the app, migrates a throwaway local database and runs the browser tests against a local Worker on an iPhone-sized screen. CI runs both on every pull request.

## Worktrees

Use one worktree per writer. `./scripts/setup-worktree` installs frozen dependencies, and T3 runs it when it creates a worktree. `./scripts/worktree-env --exec -- COMMAND` gives each worktree its own loopback port and state directory, so several dev servers and test runs can work side by side. Add `--with-port` before `--exec` for tools that need a port flag. Only stop processes you started. `./scripts/check --fix` formats and lints edited repository scripts without staging them.

## Check a source archive

Before you publish a copy of the source, check a fresh archive of the committed tree. Paths marked `export-ignore` in `.gitattributes` stay out of it.

```sh
release="$(mktemp -d)"
git archive HEAD | tar -xf - -C "$release"
bun run check:public "$release"
```

The check rejects local files, machine paths, email addresses, common token formats, image metadata and deployment settings in the Wrangler config. It cannot judge Git history, commit authors or hosting settings. Look at those yourself before making a repository public.

## Credits

The mobile tab bar uses [Liquid Glass](https://github.com/onlymoein/liquidglass). See the [upstream MIT notice](../vendor/LiquidGlass-MIT.txt).
