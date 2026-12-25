import { createAuthMiddleware } from "better-auth/api";

const RESOURCE_PATHS: ReadonlySet<string | undefined> = new Set([
  "/oauth2/authorize",
  "/oauth2/token",
]);

function namesNoResource(parameters: unknown): boolean {
  const { resource } = (parameters ?? {}) as { resource?: unknown };
  return [resource]
    .flat()
    .every((value) => value === undefined || value === "");
}

// WHY: without a resource the library issues an opaque token, which this app cannot check. The app
// has one resource, so a client that names none means that one.
export function defaultResource(resource: string) {
  return {
    matcher: ({ path }: { path?: string }) => RESOURCE_PATHS.has(path),
    handler: createAuthMiddleware(async ({ query, body }) => ({
      context: {
        ...(namesNoResource(query) ? { query: { resource } } : {}),
        ...(namesNoResource(body) ? { body: { resource } } : {}),
      },
    })),
  };
}
