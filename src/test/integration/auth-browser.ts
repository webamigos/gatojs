const ORIGIN = "http://localhost:3000";

type AuthHandler = (request: Request) => Promise<Response>;

export interface AuthBrowser {
  post(path: string, body: Record<string, unknown>): Promise<Response>;
  get(path: string, headers?: Record<string, string>): Promise<Response>;
  signedInEmail(): Promise<string | null>;
  setCookie(name: string, value: string): void;
}

function isExpired(attributes: readonly string[]): boolean {
  return attributes.some(
    (attribute) => attribute.trim().toLowerCase() === "max-age=0",
  );
}

export function openAuthBrowser(handler: AuthHandler): AuthBrowser {
  const cookies = new Map<string, string>();

  async function send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("origin", ORIGIN);
    headers.set(
      "cookie",
      [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    );
    const response = await handler(
      new Request(`${ORIGIN}/api/auth${path}`, { ...init, headers }),
    );
    for (const entry of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = entry.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value === "" || isExpired(attributes)) {
        cookies.delete(name);
      } else {
        cookies.set(name, value);
      }
    }
    return response;
  }

  const get: AuthBrowser["get"] = (path, headers = {}) =>
    send(path, { method: "GET", headers });

  return {
    get,
    setCookie: (name, value) => {
      cookies.set(name, value);
    },
    post: (path, body) =>
      send(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    async signedInEmail() {
      const response = await get("/get-session?disableCookieCache=true");
      const body = (await response.json()) as {
        user: { email: string };
      } | null;
      return body?.user.email ?? null;
    },
  };
}
