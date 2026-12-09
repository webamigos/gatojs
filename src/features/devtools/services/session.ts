import { DEVTOOLS_COOKIE_NAME } from "./guard";
import { ensureSinkInstalled, getCollector } from "./instance";

export function openOrRenewSession(existing: string | null): string {
  ensureSinkInstalled();
  const collector = getCollector();
  if (existing !== null && collector.renewSession(existing)) {
    return existing;
  }
  return collector.openSession();
}

export function sessionCookie(sessionId: string, secure: boolean): string {
  const attributes = [
    `${DEVTOOLS_COOKIE_NAME}=${sessionId}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
  ];
  if (secure) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}
