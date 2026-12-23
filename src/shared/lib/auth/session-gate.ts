export const SESSION_EXPIRED = "SESSION_EXPIRED";

const AUTHORITATIVE_PATHS = [
  "/update-user",
  "/list-accounts",
  "/unlink-account",
];
const AUTHORITATIVE_PREFIX = "/organization/";

export function requiresAuthoritativeSession(path: string): boolean {
  return (
    path.startsWith(AUTHORITATIVE_PREFIX) || AUTHORITATIVE_PATHS.includes(path)
  );
}
