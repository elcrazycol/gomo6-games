import { getInitData, refreshGomoInitData } from "./gomo";

const SESSION_KEY = "g6_games_session_v1";

function readInitialSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const auth = params.get("auth");
    if (auth) {
      window.localStorage.setItem(SESSION_KEY, auth);
      params.delete("auth");
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`,
      );
      return auth;
    }
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

let sessionToken: string | null = readInitialSessionToken();
let sessionRequest: Promise<void> | null = null;

async function ensureSessionToken(): Promise<void> {
  if (sessionToken) return;
  const initData = getInitData();
  if (!initData) return;
  if (!sessionRequest) {
    sessionRequest = (async () => {
      try {
        const res = await fetch("/api/session", {
          method: "POST",
          headers: { "X-Gomo6-Init-Data": initData, "Content-Type": "application/json" },
          body: "{}",
        });
        if (res.ok) {
          const data = (await res.json()) as { token?: unknown };
          if (typeof data.token === "string" && data.token) {
            sessionToken = data.token;
            try {
              window.localStorage.setItem(SESSION_KEY, data.token);
            } catch {
              /* storage unavailable */
            }
          }
        }
      } catch {
        /* will fall back to initData header */
      } finally {
        sessionRequest = null;
      }
    })();
  }
  await sessionRequest;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, body: unknown, retryOnAuth: boolean): Promise<T> {
  if (!sessionToken) await ensureSessionToken();
  const initData = getInitData();
  const headers: Record<string, string> = {};
  if (sessionToken) headers["X-G6-Session"] = sessionToken;
  if (initData) headers["X-Gomo6-Init-Data"] = initData;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Нет соединения с сервером");
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    if (response.status === 401 && retryOnAuth) {
      sessionToken = null;
      try {
        window.localStorage.removeItem(SESSION_KEY);
      } catch {
        /* ignore */
      }
      const refreshed = await refreshGomoInitData();
      if (refreshed) {
        return request<T>(path, body, false);
      }
      if (getInitData()) {
        // Standalone tab: initData is still present (e.g. demo/dev), retry once with it.
        return request<T>(path, body, false);
      }
      if (!getInitData()) {
        // Maybe initData exists but was not marked refreshed; retry request once with X-Gomo6-Init-Data.
        return request<T>(path, body, false);
      }
    }
    const message =
      data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "Ошибка сервера";
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export function api<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, body, true);
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Что-то пошло не так";
}
