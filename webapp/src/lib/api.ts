import { getInitData, refreshGomoInitData } from "./gomo";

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
  const initData = getInitData();
  const headers: Record<string, string> = {};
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
    if (response.status === 401 && retryOnAuth && (await refreshGomoInitData())) {
      return request<T>(path, body, false);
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
