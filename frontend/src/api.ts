const base =
  import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, "") ||
  (import.meta.env.PROD
    ? "https://2kpxlx0hxc.execute-api.ap-southeast-2.amazonaws.com"
    : "");

// Development uses Vite's /api proxy when no explicit backend is set.
export const apiUrl = (path: string) => base + "/api/" + path;

export async function readJson(response: Response) {
  try {
    return await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw Error(
      response.ok
        ? "Expected JSON from the API. Check the backend URL."
        : `API request failed (HTTP ${response.status}).`,
    );
  }
}
