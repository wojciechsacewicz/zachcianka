import { Miniflare } from "miniflare";

export function createTestMiniflare(id: string, compatibilityFlags: string[] = []) {
  return new Miniflare({
    cf: false,
    workers: [{
      config: {
        name: "api-test",
        compatibilityDate: "2026-07-30",
        compatibilityFlags,
        manifest: {
          mainModule: "worker.mjs",
          modules: {
            "worker.mjs": { type: "esm", contents: 'export default { fetch() { return new Response("ok"); } }' },
          },
        },
        env: { DB: { type: "d1", id } },
      },
    }],
  });
}
