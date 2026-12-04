import { createHash, timingSafeEqual } from "node:crypto";

export const MAX_FAILED_ATTEMPTS = 10;
export const FAILURE_WINDOW_MS = 60_000;

export type BasicAuthVerdict =
  | { status: "ok" }
  | { status: "unauthorized" }
  | { status: "locked"; retryAfterSeconds: number };

export interface BasicAuthGuard {
  check(
    authorization: string | undefined,
    clientAddress: string,
  ): BasicAuthVerdict;
}

const BASIC_PREFIX = /^basic /i;

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function parseCredentials(
  authorization: string | undefined,
): { user: string; password: string } | undefined {
  if (authorization === undefined || !BASIC_PREFIX.test(authorization)) {
    return undefined;
  }
  const decoded = Buffer.from(
    authorization.slice("Basic ".length),
    "base64",
  ).toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator === -1) {
    return undefined;
  }
  return {
    user: decoded.slice(0, separator),
    password: decoded.slice(separator + 1),
  };
}

export function createBasicAuthGuard(options: {
  user: string;
  password: string;
  now?: () => number;
}): BasicAuthGuard {
  const now = options.now ?? Date.now;
  const expectedUser = digest(options.user);
  const expectedPassword = digest(options.password);
  const failures = new Map<string, number[]>();

  function recentFailures(clientAddress: string, at: number): number[] {
    const recent = (failures.get(clientAddress) ?? []).filter(
      (failedAt) => at - failedAt < FAILURE_WINDOW_MS,
    );
    failures.set(clientAddress, recent);
    return recent;
  }

  function matches(authorization: string | undefined): boolean {
    const credentials = parseCredentials(authorization);
    const userMatches = timingSafeEqual(
      digest(credentials?.user ?? ""),
      expectedUser,
    );
    const passwordMatches = timingSafeEqual(
      digest(credentials?.password ?? ""),
      expectedPassword,
    );
    return credentials !== undefined && userMatches && passwordMatches;
  }

  return {
    check(authorization, clientAddress) {
      const at = now();
      const recent = recentFailures(clientAddress, at);
      if (recent.length >= MAX_FAILED_ATTEMPTS) {
        const oldest = Math.min(...recent);
        return {
          status: "locked",
          retryAfterSeconds: Math.ceil(
            (oldest + FAILURE_WINDOW_MS - at) / 1000,
          ),
        };
      }
      if (matches(authorization)) {
        return { status: "ok" };
      }
      recent.push(at);
      return { status: "unauthorized" };
    },
  };
}
