const SESSION_CACHE_NAME = /(?:^|\.)session_data(?:\.\d+)?$/;

export function withoutSessionCache(cookieHeader: string): string {
  return cookieHeader
    .split("; ")
    .filter((cookie) => !SESSION_CACHE_NAME.test(cookie.split("=")[0] ?? ""))
    .join("; ");
}
