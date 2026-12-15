import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const socialPreview: Plugin = {
  name: "social-preview",
  transformIndexHtml(html) {
    const origin = process.env.VITE_APP_ORIGIN || (process.env.ZACHCIANKA_DOMAIN ? "https://" + process.env.ZACHCIANKA_DOMAIN : "");
    if (origin && (new URL(origin).origin !== origin || !origin.startsWith("https://")))
      throw new Error("Provide an HTTPS origin without a path for link previews.");
    return html.replaceAll("__APP_ORIGIN__", origin);
  },
};

const staticShell: Plugin = {
  name: "static-shell",
  apply: "build",
  async writeBundle() {
    const html = await readFile("dist/index.html", "utf8");
    const worker = await readFile("public/sw.js", "utf8");
    const assets = Array.from(new Set(Array.from(html.matchAll(/(?:src|href)="(\/[^"]+)"/g), match => match[1])));
    const hash = createHash("sha256").update(html).update(worker);
    for (const path of assets) hash.update(await readFile("dist" + path));
    const version = hash.digest("hex").slice(0, 16);
    await writeFile("dist/sw.js", `self.shell = ${JSON.stringify({ version, assets })};\n${worker}`);
    await writeFile("dist/_redirects", "/login / 200\n/login/ / 200\n/connect / 200\n/connect/ / 200\n");
    await writeFile("dist/_headers", `/*
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self' blob:
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/sw.js
  Cache-Control: no-cache
`);
  }
};

export default defineConfig(({ command }) => ({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [react(), socialPreview, command === "serve" && cloudflare({
    config: { assets: { not_found_handling: "single-page-application" } }
  }), staticShell]
}));
