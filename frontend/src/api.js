let token = "";
export function setToken(value) {
  token = value || "";
}
export const baseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(
  /\/$/,
  "",
);
export async function request(
  path,
  { method = "GET", body, signal, binary = false, timeoutMs = 20000 } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const multipart = body instanceof FormData;
    const response = await fetch(baseUrl + "/api" + path, {
      method,
      signal: controller.signal,
      headers: {
        ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined
        ? { body: multipart ? body : JSON.stringify(body) }
        : {}),
    });
    const json = response.headers
      .get("content-type")
      ?.includes("application/json");
    if (binary && response.ok) return response.blob();
    const data = json
      ? await response.json()
      : {
          message:
            response.status === 404
              ? "This feature is not available in the current backend."
              : "The server returned an unexpected response.",
        };
    if (!response.ok) {
      const error = new Error(
        data.error || data.message || `Request failed (${response.status})`,
      );
      error.details = data.errors || data.missingColumns;
      error.status = response.status;
      if (response.status === 401 && token)
        window.dispatchEvent(new Event("matrix-session-expired"));
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError")
      throw new Error(
        "The request timed out. Check that the backend is running, then try again.",
      );
    if (error instanceof TypeError)
      throw new Error(
        "Cannot connect to the backend. Start Express and check the frontend API proxy port.",
      );
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
