import { isIP } from "node:net";
import { isBlockedAddress } from "./blocked-address";
import type { OutboundPolicy } from "./policy";

export type OutboundUrlProblem =
  "invalid-url" | "scheme" | "credentials" | "host" | "port" | "not-allowed";

export type OutboundUrlCheck =
  { ok: true; url: URL } | { ok: false; problem: OutboundUrlProblem };

const MAX_URL_LENGTH = 2048;
const FIRST_UNPRIVILEGED_PORT = 1024;
const HTTP_ONLY_PORT = "8080";
const LOCAL_NAME_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];
const DOTTED_NAME_WITHOUT_EMPTY_LABELS = /^[^.]+(\.[^.]+)+$/;

export function withoutIpv6Brackets(hostname: string): string {
  return hostname.replace(/[[\]]/g, "");
}

function isAllowedScheme(protocol: string, policy: OutboundPolicy): boolean {
  return (
    protocol === "https:" || (policy.allowHttp === true && protocol === "http:")
  );
}

function isPublicName(hostname: string): boolean {
  return (
    DOTTED_NAME_WITHOUT_EMPTY_LABELS.test(hostname) &&
    !LOCAL_NAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  );
}

function isReachableHost(
  hostname: string,
  { allowPrivateNetworks }: OutboundPolicy,
): boolean {
  const address = withoutIpv6Brackets(hostname);
  return isIP(address) === 0
    ? isPublicName(hostname)
    : !isBlockedAddress(address, { allowPrivateNetworks });
}

function isAllowedPort({ port, protocol }: URL): boolean {
  if (port === HTTP_ONLY_PORT) {
    return protocol === "http:";
  }
  return port === "" || Number(port) >= FIRST_UNPRIVILEGED_PORT;
}

function matchesEntry(hostname: string, entry: string): boolean {
  return entry.startsWith("*.")
    ? hostname.endsWith(entry.slice(1))
    : hostname === entry;
}

function isListedHost(
  hostname: string,
  { allowedHosts }: OutboundPolicy,
): boolean {
  return (
    allowedHosts === undefined ||
    allowedHosts.some((entry) => matchesEntry(hostname, entry))
  );
}

function problemOf(
  url: URL,
  hostname: string,
  policy: OutboundPolicy,
): OutboundUrlProblem | null {
  if (!isAllowedScheme(url.protocol, policy)) {
    return "scheme";
  }
  if (url.username !== "" || url.password !== "") {
    return "credentials";
  }
  if (!isReachableHost(hostname, policy)) {
    return "host";
  }
  if (!isAllowedPort(url)) {
    return "port";
  }
  return isListedHost(hostname, policy) ? null : "not-allowed";
}

export function checkOutboundUrl(
  url: string,
  policy: OutboundPolicy,
): OutboundUrlCheck {
  const parsed = URL.parse(url);
  if (parsed === null || url.length > MAX_URL_LENGTH || url.includes("#")) {
    return { ok: false, problem: "invalid-url" };
  }
  const hostname = parsed.hostname.replace(/\.$/, "");
  const problem = problemOf(parsed, hostname, policy);
  if (problem !== null) {
    return { ok: false, problem };
  }
  parsed.hostname = hostname;
  return { ok: true, url: parsed };
}
