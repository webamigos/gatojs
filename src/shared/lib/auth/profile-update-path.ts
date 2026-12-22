import { APIError } from "better-auth/api";

const PROFILE_UPDATE_PATH = "/update-user";

export function assertProfileUpdateNotFromHttp(
  path: string,
  request: Request | undefined,
): void {
  if (path === PROFILE_UPDATE_PATH && request !== undefined) {
    throw new APIError("FORBIDDEN", {
      code: "ACCOUNT_PAGE_ONLY",
      message: "This change is only available on the account page",
    });
  }
}
