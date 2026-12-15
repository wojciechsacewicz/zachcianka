import { handleRequest } from "@zachcianka/api";
import type { Env } from "@zachcianka/api/types";

export default {
  async fetch(request: Request, env: Env, context: ExecutionContext) {
    const response = await handleRequest(request, env, task => context.waitUntil(task));
    if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "no-referrer");
    if (new URL(request.url).protocol === "https:")
      response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    return response;
  }
};
