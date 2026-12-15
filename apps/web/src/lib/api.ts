export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
let initial: { path: string; request: Promise<unknown> } | undefined;
export const homePath = (id?: string | null, item?: string | null) =>
  "/api/home" +
  (item
    ? "?item=" + encodeURIComponent(item)
    : id
      ? "?list=" + encodeURIComponent(id)
      : "");
export function preloadHome() {
  const query = new URLSearchParams(location.search);
  const path = homePath(query.get("list"), query.get("item"));
  const request = api(path);
  void request.catch(() => {});
  initial = { path, request };
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (initial?.path === path && !options.method) {
    const { request } = initial;
    initial = undefined;
    return request as Promise<T>;
  }
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const text = await response.text();
  let result: unknown;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(
      response.status,
      "invalid_response",
      "Invalid server response",
    );
  }
  if (!response.ok) {
    const error = result as { error?: string; message?: string } | null;
    throw new ApiError(
      response.status,
      error?.error ?? "request_failed",
      error?.message ?? "Something went wrong",
    );
  }
  return result as T;
}
export const post = <T>(path: string, data?: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) });
export const patch = <T>(path: string, data: unknown) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(data) });
export const del = <T>(path: string) => api<T>(path, { method: "DELETE" });
