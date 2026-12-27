import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { test } from "@fast-check/vitest";
import {
  IMPERSONATION_ALLOWED_PATHS,
  IMPERSONATION_BLOCKED_PATHS,
  IMPERSONATION_BLOCKED_PREFIXES,
  assertNotImpersonating,
  isImpersonationBlockedPath,
} from "../impersonation-block";

const BLOCKED_MESSAGE =
  "This action is not available while you act as another user";

const IMPERSONATED = { session: { impersonatedBy: "u-super" } };
const OWN_SESSION = { session: { impersonatedBy: null } };

const JSON_REFUSED_EXACT_PATHS = [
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
  "/sign-in/magic-link",
  "/oauth2/consent",
  "/oauth2/continue",
];

const REDIRECTED_EXACT_PATHS = ["/magic-link/verify"];

const EXACT_PATHS = [...JSON_REFUSED_EXACT_PATHS, ...REDIRECTED_EXACT_PATHS];

const OPEN_PATHS = [
  "/get-session",
  "/sign-out",
  "/organization/set-active",
  "/organization/list",
  "/organization/reject-invitation",
  "/organization/update",
  "/sign-in/email",
  "/update-session",
  "/two-factorial",
  "/passkeys",
  "/two-factor",
  "/passkey",
  "/oauth2",
  "/oauth2/consents",
  "/oauth2/token",
  "/admin",
  "/administrator/x",
  "/admin/stop-impersonating",
  "",
];

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

function sessionLoader<T>(session: T): () => Promise<T> {
  return async () => session;
}

describe("the blocked surface", () => {
  it("lists exactly the thirty-one blocked exact paths", () => {
    expect([...IMPERSONATION_BLOCKED_PATHS].sort()).toEqual(
      [...EXACT_PATHS].sort(),
    );
  });

  it("lists exactly the four blocked prefixes", () => {
    expect([...IMPERSONATION_BLOCKED_PREFIXES].sort()).toEqual([
      "/admin/",
      "/callback/",
      "/passkey/",
      "/two-factor/",
    ]);
  });

  it("allows only /admin/stop-impersonating", () => {
    expect([...IMPERSONATION_ALLOWED_PATHS]).toEqual([
      "/admin/stop-impersonating",
    ]);
  });
});

describe("isImpersonationBlockedPath", () => {
  it.each(EXACT_PATHS)("blocks %s whatever the body", (path) => {
    expect(isImpersonationBlockedPath(path, {})).toBe(true);
    expect(isImpersonationBlockedPath(path, undefined)).toBe(true);
    expect(isImpersonationBlockedPath(path, null)).toBe(true);
  });

  it.each(["/two-factor/enable", "/two-factor/verify-totp", "/passkey/add"])(
    "blocks the plugin path %s",
    (path) => {
      expect(isImpersonationBlockedPath(path, {})).toBe(true);
    },
  );

  it.each([
    "/admin/list-users",
    "/admin/set-role",
    "/admin/impersonate-user",
    "/admin/get-user",
    "/admin/has-permission",
    "/admin/ban-user",
  ])("blocks the admin path %s", (path) => {
    expect(isImpersonationBlockedPath(path, {})).toBe(true);
  });

  it.each(OPEN_PATHS)("does not block %j", (path) => {
    expect(isImpersonationBlockedPath(path, {})).toBe(false);
  });

  it.each(["/change-password/", "/change-passwords", "/Change-Password"])(
    "does not block the near miss %s",
    (path) => {
      expect(isImpersonationBlockedPath(path, {})).toBe(false);
    },
  );

  test.prop([fc.string()])(
    "blocks any path under /admin/ except /admin/stop-impersonating",
    (suffix) => {
      expect(isImpersonationBlockedPath(`/admin/${suffix}`, {})).toBe(
        suffix !== "stop-impersonating",
      );
    },
  );

  test.prop([fc.string({ minLength: 1 })])(
    "blocks any path under /two-factor/ and /passkey/",
    (suffix) => {
      expect(isImpersonationBlockedPath(`/two-factor/${suffix}`, {})).toBe(
        true,
      );
      expect(isImpersonationBlockedPath(`/passkey/${suffix}`, {})).toBe(true);
    },
  );

  test.prop([fc.string({ minLength: 1 })])(
    "does not block a path that merely starts with the plugin name",
    (suffix) => {
      expect(
        isImpersonationBlockedPath(
          `/two-factor${suffix.replace("/", "x")}`,
          {},
        ),
      ).toBe(false);
      expect(
        isImpersonationBlockedPath(`/passkey${suffix.replace("/", "x")}`, {}),
      ).toBe(false);
    },
  );
});

const PROFILE_KEYS = ["name", "image"];

const extraKey = fc
  .string()
  .filter((key) => !PROFILE_KEYS.includes(key) && key !== "data");

const profileFields = fc.record(
  { name: fc.anything(), image: fc.anything() },
  { requiredKeys: [] },
);

describe("isImpersonationBlockedPath for /update-user", () => {
  it.each([
    [{ name: "New" }],
    [{ image: "https://cdn.example/a.png" }],
    [{ image: null }],
    [{ name: "New", image: "https://cdn.example/a.png" }],
    [{ data: { name: "New" } }],
    [{ data: { image: "https://cdn.example/a.png" } }],
    [{ data: { name: "New", image: "https://cdn.example/a.png" } }],
    [{ name: "New", data: { image: "https://cdn.example/a.png" } }],
  ])("allows the profile body %j", (body) => {
    expect(isImpersonationBlockedPath("/update-user", body)).toBe(false);
  });

  it.each([[undefined], [null], [{}], [{ data: {} }]])(
    "allows the empty body %j",
    (body) => {
      expect(isImpersonationBlockedPath("/update-user", body)).toBe(false);
    },
  );

  it.each([
    [{ email: "x@example.com" }],
    [{ data: { email: "x@example.com" } }],
    [{ name: "New", email: "x@example.com" }],
    [{ data: { name: "New", email: "x@example.com" } }],
    [{ email: "x@example.com", data: { name: "New" } }],
    [{ name: "New", data: { email: "x@example.com" } }],
    [{ locale: "pl" }],
    [{ name: "New", locale: "pl" }],
    [{ phone: "+48500100200" }],
    [{ data: { phone: "+48500100200" } }],
    [{ data: { name: "New", phone: "+48500100200" } }],
    [{ image: "https://cdn.example/a.png", data: { phone: "+48500100200" } }],
    [{ twoFactorEnabled: false }],
    [{ emailVerified: true }],
    [{ role: "admin" }],
    [{ banned: false }],
    [{ favouriteColour: "teal" }],
    [{ constructor: "x" }],
    [{ toString: "x" }],
    [{ data: { toString: "x" } }],
    [{ Name: "New" }],
    [{ images: "https://cdn.example/a.png" }],
    [{ "": "x" }],
    [{ data: null }],
    [{ data: "x" }],
    [{ data: ["name"] }],
  ])(
    "blocks the body %j that carries a field other than name and image",
    (body) => {
      expect(isImpersonationBlockedPath("/update-user", body)).toBe(true);
    },
  );

  test.prop([profileFields, extraKey, fc.anything()])(
    "blocks any body with a top-level key outside name and image",
    (profile, key, value) => {
      const body = { ...profile, ...Object.fromEntries([[key, value]]) };

      expect(isImpersonationBlockedPath("/update-user", body)).toBe(true);
    },
  );

  test.prop([profileFields, profileFields, extraKey, fc.anything()])(
    "blocks any body whose data carries a key outside name and image",
    (top, nested, key, value) => {
      const body = {
        ...top,
        data: { ...nested, ...Object.fromEntries([[key, value]]) },
      };

      expect(isImpersonationBlockedPath("/update-user", body)).toBe(true);
    },
  );

  test.prop([profileFields, fc.option(profileFields, { nil: undefined })])(
    "allows any body made only of name and image, flat or in data",
    (top, nested) => {
      const body = nested === undefined ? top : { ...top, data: nested };

      expect(isImpersonationBlockedPath("/update-user", body)).toBe(false);
    },
  );

  it("does not apply the profile rule to other paths", () => {
    expect(
      isImpersonationBlockedPath("/get-session", {
        data: { email: "x@example.com" },
      }),
    ).toBe(false);
    expect(isImpersonationBlockedPath("/get-session", { locale: "pl" })).toBe(
      false,
    );
    expect(
      isImpersonationBlockedPath("/organization/update", {
        data: { phone: "+48500100200" },
      }),
    ).toBe(false);
  });
});

describe("/update-user in an impersonated session", () => {
  it.each([
    [{ name: "New" }],
    [{ image: "https://cdn.example/a.png" }],
    [{ name: "New", image: "https://cdn.example/a.png" }],
    [{ data: { name: "New", image: "https://cdn.example/a.png" } }],
    [{}],
  ])("lets %j through", async (body) => {
    expect(
      await rejection(
        assertNotImpersonating(
          "/update-user",
          body,
          sessionLoader(IMPERSONATED),
        ),
      ),
    ).toBeNull();
  });

  it.each([
    [{ name: "New", email: "x@example.com" }],
    [{ locale: "pl" }],
    [{ data: { phone: "+48500100200" } }],
    [{ favouriteColour: "teal" }],
    [{ twoFactorEnabled: false }],
  ])("refuses %j with 403 IMPERSONATION_BLOCKED", async (body) => {
    const error = await rejection(
      assertNotImpersonating("/update-user", body, sessionLoader(IMPERSONATED)),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: { code: "IMPERSONATION_BLOCKED", message: BLOCKED_MESSAGE },
    });
  });

  test.prop([profileFields, extraKey, fc.anything()])(
    "refuses any body with a key outside name and image",
    async (profile, key, value) => {
      const body = { ...profile, ...Object.fromEntries([[key, value]]) };

      const error = await rejection(
        assertNotImpersonating(
          "/update-user",
          body,
          sessionLoader(IMPERSONATED),
        ),
      );

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        body: { code: "IMPERSONATION_BLOCKED" },
      });
    },
  );
});

describe("/update-user in a session that is not impersonated", () => {
  it.each([
    [{ name: "New" }],
    [{ image: "https://cdn.example/a.png" }],
    [{ name: "New", image: "https://cdn.example/a.png" }],
    [{ name: "New", email: "x@example.com" }],
    [{ locale: "pl" }],
    [{ data: { phone: "+48500100200" } }],
    [{ favouriteColour: "teal" }],
  ])("lets %j through", async (body) => {
    expect(
      await rejection(
        assertNotImpersonating(
          "/update-user",
          body,
          sessionLoader(OWN_SESSION),
        ),
      ),
    ).toBeNull();
    expect(
      await rejection(
        assertNotImpersonating("/update-user", body, sessionLoader(null)),
      ),
    ).toBeNull();
  });

  test.prop([profileFields, extraKey, fc.anything()])(
    "lets any body through",
    async (profile, key, value) => {
      const body = { ...profile, ...Object.fromEntries([[key, value]]) };

      expect(
        await rejection(
          assertNotImpersonating(
            "/update-user",
            body,
            sessionLoader(OWN_SESSION),
          ),
        ),
      ).toBeNull();
    },
  );
});

describe("assertNotImpersonating", () => {
  it.each(JSON_REFUSED_EXACT_PATHS)(
    "refuses %s in an impersonated session with 403 IMPERSONATION_BLOCKED",
    async (path) => {
      const error = await rejection(
        assertNotImpersonating(path, {}, sessionLoader(IMPERSONATED)),
      );

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: { code: "IMPERSONATION_BLOCKED", message: BLOCKED_MESSAGE },
      });
    },
  );

  it("refuses an admin path in an impersonated session", async () => {
    const error = await rejection(
      assertNotImpersonating(
        "/admin/list-users",
        {},
        sessionLoader(IMPERSONATED),
      ),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: { code: "IMPERSONATION_BLOCKED" },
    });
  });

  it.each([{ data: { email: "x@example.com" } }, { email: "x@example.com" }])(
    "refuses /update-user with the email body %j",
    async (body) => {
      const error = await rejection(
        assertNotImpersonating(
          "/update-user",
          body,
          sessionLoader(IMPERSONATED),
        ),
      );

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        body: { code: "IMPERSONATION_BLOCKED" },
      });
    },
  );

  it.each([{ data: { name: "New" } }, { name: "x" }])(
    "lets /update-user with the name body %j through",
    async (body) => {
      expect(
        await rejection(
          assertNotImpersonating(
            "/update-user",
            body,
            sessionLoader(IMPERSONATED),
          ),
        ),
      ).toBeNull();
    },
  );

  it.each(OPEN_PATHS)(
    "lets %j through in an impersonated session",
    async (path) => {
      expect(
        await rejection(
          assertNotImpersonating(path, {}, sessionLoader(IMPERSONATED)),
        ),
      ).toBeNull();
    },
  );

  it.each(EXACT_PATHS)(
    "lets %s through in a session that is not impersonated",
    async (path) => {
      expect(
        await rejection(
          assertNotImpersonating(path, {}, sessionLoader(OWN_SESSION)),
        ),
      ).toBeNull();
    },
  );

  it("treats a session without the impersonatedBy field as not impersonated", async () => {
    expect(
      await rejection(
        assertNotImpersonating(
          "/change-password",
          {},
          sessionLoader({ session: {} }),
        ),
      ),
    ).toBeNull();
  });

  it.each(["/change-password", "/admin/list-users", "/two-factor/enable"])(
    "does not throw for %s without any session",
    async (path) => {
      expect(
        await rejection(assertNotImpersonating(path, {}, sessionLoader(null))),
      ).toBeNull();
    },
  );

  it.each([...OPEN_PATHS, "/admin/stop-impersonating"])(
    "never loads the session for the unblocked path %j",
    async (path) => {
      const loadSession = vi.fn(async () => IMPERSONATED);

      await assertNotImpersonating(path, {}, loadSession);

      expect(loadSession).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ name: "x" }],
    [{ image: "y" }],
    [{ name: "x", image: "y" }],
    [{ data: { name: "x" } }],
  ])("never loads the session for /update-user with %j", async (body) => {
    const loadSession = vi.fn(async () => IMPERSONATED);

    await assertNotImpersonating("/update-user", body, loadSession);

    expect(loadSession).not.toHaveBeenCalled();
  });

  it.each([
    ["/change-password", {}],
    ["/admin/list-users", {}],
    ["/two-factor/enable", {}],
    ["/verify-password", {}],
    ["/update-user", { email: "x@example.com" }],
    ["/update-user", { data: { email: "x@example.com" } }],
    ["/update-user", { locale: "pl" }],
    ["/update-user", { data: { phone: "+48500100200" } }],
  ])(
    "loads the session exactly once for the blocked %s %j",
    async (path, body) => {
      const loadSession = vi.fn(async () => OWN_SESSION);

      await assertNotImpersonating(path, body, loadSession);

      expect(loadSession).toHaveBeenCalledTimes(1);
    },
  );

  it("propagates a failing session load for a blocked path", async () => {
    const error = await rejection(
      assertNotImpersonating("/change-password", {}, async () => {
        throw new Error("db down");
      }),
    );

    expect(error).toMatchObject({ message: "db down" });
  });
});
