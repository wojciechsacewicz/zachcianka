import { defineConfig, devices } from "@playwright/test";

// Unique E2E port per concurrent worktree to avoid interfering with other sessions.
const webPort=Number(process.env.ZACHCIANKA_E2E_PORT??process.env.E2E_PORT??process.env.PLAYWRIGHT_WEB_PORT??3217);
const webOrigin=`http://127.0.0.1:${webPort}`;
const persistencePath=`.wrangler/e2e-${process.pid}`;

export default defineConfig({
 testDir:"./e2e",
 timeout:45_000,
 expect:{timeout:10_000},
 retries:process.env.CI?2:0,
 workers:1,
 fullyParallel:false,
 reporter:process.env.CI?[["github"],["html",{open:"never"}]]:"list",
 outputDir:process.env.PLAYWRIGHT_OUTPUT_DIR??"./test-results",
 use:{
  baseURL:webOrigin,
  ...devices["iPhone 13"],
  browserName:"chromium",
  locale:"en-US",
  screenshot:"only-on-failure",
  trace:"retain-on-failure"
 },
 webServer:[{
  command:`vite build --configLoader native && wrangler d1 migrations apply zachcianka-prod --local --config wrangler.jsonc --persist-to ${persistencePath} && wrangler dev --local --config wrangler.jsonc --local-upstream 127.0.0.1:${webPort} --inspector-port 0 --ip 127.0.0.1 --port ${webPort} --persist-to ${persistencePath}`,
  url:webOrigin+"/api/health",
  reuseExistingServer:false,
  timeout:180_000
 }]
});
