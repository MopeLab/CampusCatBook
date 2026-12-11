export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
let csrf = "";
export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    if (!csrf)
      csrf = (await request<{ token: string }>("/admin/auth/csrf")).token;
    headers["X-CSRF"] = csrf;
    if (body !== undefined && !(body instanceof FormData))
      headers["Content-Type"] = "application/json";
  }
  const response = await fetch("/api/v1" + path, {
    method,
    headers,
    body: body instanceof FormData ? body : JSON.stringify(body),
    signal,
  });
  if (path.startsWith("/admin/auth/") || response.status === 403) csrf = "";
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new ApiError(response.status, problem?.title ?? "请求失败，请重试", problem?.code);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
