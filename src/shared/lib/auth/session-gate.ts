const AUTHORITATIVE_PATHS = ["/update-user", "/list-accounts"];
const AUTHORITATIVE_PREFIX = "/organization/";

export function requiresAuthoritativeSession(path: string): boolean {
  return (
    path.startsWith(AUTHORITATIVE_PREFIX) || AUTHORITATIVE_PATHS.includes(path)
  );
}
