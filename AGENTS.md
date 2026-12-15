# Zachcianka

- Keep private project briefs verbatim and out of releases. Read DESIGN.md before UI work. Keep PL/EN and system preferences, touch and keyboard access, safe areas and reduced motion.
- Use Bun with bun.lock. Run bun install --frozen-lockfile, bun run check and bun run test:e2e. See docs/setup.md. Use one worktree per writer and ./scripts/worktree-env for isolated ports. Never kill sibling processes.
- apps/web is a static Vite PWA. src/main.tsx routes screens. src/worker.ts serves dynamic endpoints. Production is Cloudflare Workers with D1 only. Preserve the domain and database binding.
- apps/api/src/app.ts is the Fetch entry point. Keep authorization in shared services for REST and OAuth-scoped MCP. Use bound SQL, atomic D1 batches and forward-only migrations in apps/api/migrations/. Never rewrite deployed migrations.
- Keep secrets, .dev.vars, local D1 state, screenshots of real data and test accounts out of Git. Require passing CI before production deployment. Never change unrelated DNS records.
- Verify real usage and report gaps. Use ./scripts/check --fix for script edits. Ship only with explicit approval. Respect branch protection. Write technical docs in English.
