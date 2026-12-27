import { APIError } from "better-auth/api";
import { env } from "@/env";
import {
  MAGIC_LINK_REQUEST_PATH,
  MAGIC_LINK_VERIFY_PATH,
} from "./magic-link-paths";

export const IMPERSONATION_BLOCKED_PATHS: readonly string[] = [
  "/change-password",
  "/set-password",
  "/change-email",
  "/delete-user",
  "/delete-user/callback",
  "/link-social",
  "/unlink-account",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/list-sessions",
  "/get-access-token",
  "/refresh-token",
  "/organization/delete",
  "/organization/leave",
  "/organization/update-member-role",
  "/organization/remove-member",
  "/organization/cancel-invitation",
  "/organization/invite-member",
  "/organization/create-role",
  "/organization/update-role",
  "/organization/delete-role",
  "/verify-password",
  "/organization/accept-invitation",
  "/organization/create",
  "/sign-in/social",
  "/account-info",
  MAGIC_LINK_REQUEST_PATH,
  MAGIC_LINK_VERIFY_PATH,
  "/oauth2/consent",
  "/oauth2/continue",
];

export const IMPERSONATION_BLOCKED_PREFIXES: readonly string[] = [
  "/two-factor/",
  "/passkey/",
  "/admin/",
  "/callback/",
];

export const IMPERSONATION_ALLOWED_PATHS: readonly string[] = [
  "/admin/stop-impersonating",
];

const UPDATE_USER_PATH = "/update-user";

const PROFILE_FIELDS: readonly string[] = ["name", "image"];
const NESTED_FIELDS_KEY = "data";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value);
}

function hasOnlyProfileFields(value: Record<string, unknown>): boolean {
  return Object.keys(value).every((key) => PROFILE_FIELDS.includes(key));
}

function updatesMoreThanProfile(body: unknown): boolean {
  if (!isRecord(body)) {
    return false;
  }
  return Object.keys(body).some((key) => {
    if (key === NESTED_FIELDS_KEY) {
      const nested = body[key];
      return !isPlainRecord(nested) || !hasOnlyProfileFields(nested);
    }
    return !PROFILE_FIELDS.includes(key);
  });
}

export function isImpersonationBlockedPath(
  path: string,
  body: unknown,
): boolean {
  if (IMPERSONATION_ALLOWED_PATHS.includes(path)) {
    return false;
  }
  if (path === UPDATE_USER_PATH) {
    return updatesMoreThanProfile(body);
  }
  return (
    IMPERSONATION_BLOCKED_PATHS.includes(path) ||
    IMPERSONATION_BLOCKED_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}

const IMPERSONATION_BLOCKED_CODE = "IMPERSONATION_BLOCKED";

const IMPERSONATION_BLOCKED_ERROR_BODY = {
  code: IMPERSONATION_BLOCKED_CODE,
  message: "This action is not available while you act as another user",
};

const BROWSER_NAVIGATION_PREFIX = "/callback/";

function appUrlWithoutSlash(): string {
  return env.APP_URL.replace(/\/$/, "");
}

export function impersonationRefusal(
  path: string,
): { redirect: string } | { json: typeof IMPERSONATION_BLOCKED_ERROR_BODY } {
  if (path === MAGIC_LINK_VERIFY_PATH) {
    return {
      redirect: `${appUrlWithoutSlash()}/sign-in?method=magic-link&error=${IMPERSONATION_BLOCKED_CODE}`,
    };
  }
  if (path.startsWith(BROWSER_NAVIGATION_PREFIX)) {
    const appUrl = appUrlWithoutSlash();
    const provider = encodeURIComponent(
      path.slice(BROWSER_NAVIGATION_PREFIX.length),
    );
    return {
      redirect: `${appUrl}/sign-in?error=${IMPERSONATION_BLOCKED_CODE}&provider=${provider}`,
    };
  }
  return { json: IMPERSONATION_BLOCKED_ERROR_BODY };
}

export async function assertNotImpersonating(
  path: string,
  body: unknown,
  loadSession: () => Promise<{
    session: { impersonatedBy?: string | null };
  } | null>,
  redirect?: (url: string) => Error,
): Promise<void> {
  if (!isImpersonationBlockedPath(path, body)) {
    return;
  }
  const session = await loadSession();
  const impersonating = (session?.session.impersonatedBy ?? null) !== null;
  if (!impersonating) {
    return;
  }
  const refusal = impersonationRefusal(path);
  if ("redirect" in refusal && redirect) {
    throw redirect(refusal.redirect);
  }
  throw new APIError("FORBIDDEN", IMPERSONATION_BLOCKED_ERROR_BODY);
}
