export const LOOPBACK_HOSTS: readonly string[] = [
  "localhost",
  "127.0.0.1",
  "[::1]",
];

export function mcpOriginOf(appUrl: string | undefined): string | null {
  if (appUrl === undefined || !URL.canParse(appUrl)) {
    return null;
  }
  const { href, origin, protocol, hostname } = new URL(appUrl);
  const isSecure =
    protocol === "https:" ||
    (protocol === "http:" && LOOPBACK_HOSTS.includes(hostname));
  return isSecure && href === `${origin}/` ? origin : null;
}

export function mcpResourceOf(origin: string): string {
  return `${origin}/api/mcp`;
}
