import { describe, expect, it } from "vitest";
import { assertProfileUpdateNotFromHttp } from "../profile-update-path";

const REQUEST = new Request("http://localhost:3000/api/auth/update-user", {
  method: "POST",
});

function refusalOf(path: string, request: Request | undefined): unknown {
  try {
    assertProfileUpdateNotFromHttp(path, request);
  } catch (error) {
    return error;
  }
  return null;
}

describe("assertProfileUpdateNotFromHttp", () => {
  it("refuses /update-user from an HTTP request with 403 ACCOUNT_PAGE_ONLY", () => {
    expect(refusalOf("/update-user", REQUEST)).toMatchObject({
      name: "APIError",
      status: "FORBIDDEN",
      statusCode: 403,
      body: {
        code: "ACCOUNT_PAGE_ONLY",
        message: "This change is only available on the account page",
      },
    });
  });

  it("lets a server call without a request through", () => {
    expect(refusalOf("/update-user", undefined)).toBeNull();
  });

  it.each([
    "/get-session",
    "/update-session",
    "/change-password",
    "/organization/update",
    "/sign-in/email",
    "/admin/update-user",
    "/update-user-settings",
    "",
  ])("leaves an HTTP request to %j alone", (path) => {
    expect(refusalOf(path, REQUEST)).toBeNull();
  });
});
