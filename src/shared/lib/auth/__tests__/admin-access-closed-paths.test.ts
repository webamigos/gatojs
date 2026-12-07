import { APIError } from "better-auth/api";
import { describe, expect, it } from "vitest";
import {
  ADMIN_TARGET_PATHS,
  CLOSED_ADMIN_PATHS,
  assertAdminActionAllowed,
} from "../admin-access";
import type { UserRole } from "../roles";

const CLOSED_MESSAGE = "Ta akcja jest dostępna tylko w panelu użytkowników";

const CLOSED_PATHS = [
  "/admin/ban-user",
  "/admin/unban-user",
  "/admin/revoke-user-sessions",
  "/admin/set-user-password",
  "/admin/set-role",
  "/admin/remove-user",
] as const;

const ACTORS: readonly UserRole[] = ["user", "admin", "superadmin"];
const TARGETS: readonly (UserRole | null)[] = [
  null,
  "user",
  "admin",
  "superadmin",
];

type Input = Parameters<typeof assertAdminActionAllowed>[0];

function caughtError(input: Input): unknown {
  try {
    assertAdminActionAllowed(input);
  } catch (error) {
    return error;
  }
  return null;
}

function inputFor(
  path: string,
  actorRole: UserRole,
  targetRole: UserRole | null,
): Input {
  return {
    path,
    actorRole,
    targetRole,
    requestedRole: null,
    adminImpersonation: false,
  };
}

describe("CLOSED_ADMIN_PATHS", () => {
  it("lists exactly the six endpoints the users commands replace or close", () => {
    expect([...CLOSED_ADMIN_PATHS].sort()).toEqual([
      "/admin/ban-user",
      "/admin/remove-user",
      "/admin/revoke-user-sessions",
      "/admin/set-role",
      "/admin/set-user-password",
      "/admin/unban-user",
    ]);
  });

  it.each(CLOSED_PATHS)(
    "%s stays a guarded target path so the before hook still runs",
    (path) => {
      expect(ADMIN_TARGET_PATHS).toContain(path);
    },
  );
});

describe("assertAdminActionAllowed: closed endpoints", () => {
  it.each(
    CLOSED_PATHS.flatMap((path) =>
      ACTORS.flatMap((actor) =>
        TARGETS.map((target) => [path, actor, target] as const),
      ),
    ),
  )(
    "%s: actor %s, target %s → 403 with the users panel message",
    (path, actor, target) => {
      const error = caughtError(inputFor(path, actor, target));
      expect(error).toBeInstanceOf(APIError);
      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: { message: CLOSED_MESSAGE },
      });
    },
  );

  it.each(CLOSED_PATHS)(
    "%s: a superadmin on a regular user is refused before the superadmin early return",
    (path) => {
      expect(caughtError(inputFor(path, "superadmin", "user"))).toMatchObject({
        statusCode: 403,
        body: { message: CLOSED_MESSAGE },
      });
    },
  );

  it.each(CLOSED_PATHS)(
    "%s: the closed message wins over the service-account message for an admin on a superadmin",
    (path) => {
      expect(caughtError(inputFor(path, "admin", "superadmin"))).toMatchObject({
        body: { message: CLOSED_MESSAGE },
      });
    },
  );

  it.each(CLOSED_PATHS)(
    "%s: a request granting the superadmin role still gets the closed message from a superadmin",
    (path) => {
      expect(
        caughtError({
          ...inputFor(path, "superadmin", "user"),
          requestedRole: "superadmin",
        }),
      ).toMatchObject({ body: { message: CLOSED_MESSAGE } });
    },
  );

  it.each(["/admin/ban-user/", "/admin/BAN-USER", "admin/ban-user"])(
    "%s is not one of the closed paths",
    (path) => {
      expect(caughtError(inputFor(path, "superadmin", "user"))).toBeNull();
    },
  );
});

describe("assertAdminActionAllowed: endpoints that stay open", () => {
  it.each([
    ["/admin/update-user", "superadmin", "superadmin"],
    ["/admin/revoke-user-session", "admin", "admin"],
    ["/admin/list-user-sessions", "superadmin", "user"],
  ] as const)("%s: actor %s on %s is still allowed", (path, actor, target) => {
    expect(caughtError(inputFor(path, actor, target))).toBeNull();
  });

  it("/admin/impersonate-user keeps its own rule and message", () => {
    expect(
      caughtError({
        ...inputFor("/admin/impersonate-user", "superadmin", "user"),
      }),
    ).toBeNull();
    expect(
      caughtError(inputFor("/admin/impersonate-user", "admin", "user")),
    ).toMatchObject({
      statusCode: 403,
      body: { message: "Brak uprawnień do podszycia się pod tego użytkownika" },
    });
  });

  it("/admin/update-user keeps the superadmin-account message for an admin", () => {
    expect(
      caughtError(inputFor("/admin/update-user", "admin", "superadmin")),
    ).toMatchObject({
      body: { message: "Konto serwisowe może zmieniać tylko superadmin" },
    });
  });
});

describe("assertAdminActionAllowed: granting superadmin through a closed path", () => {
  it.each(["/admin/set-role", "/admin/remove-user"])(
    "%s: an admin requesting the superadmin role still gets the superadmin-only message",
    (path) => {
      expect(
        caughtError({
          ...inputFor(path, "admin", "user"),
          requestedRole: "superadmin",
        }),
      ).toMatchObject({
        statusCode: 403,
        body: { message: "Rolę superadmin może nadać tylko superadmin" },
      });
    },
  );
});

describe("assertAdminActionAllowed: /admin/update-user carrying a role", () => {
  it.each(
    (["admin", "superadmin"] as const).flatMap((actor) =>
      (["user", "admin"] as const).flatMap((requestedRole) =>
        TARGETS.filter((target) => target !== null).map(
          (target) => [actor, requestedRole, target] as const,
        ),
      ),
    ),
  )(
    "actor %s changing the role to %s on a %s account is refused with the users panel message",
    (actor, requestedRole, target) => {
      const error = caughtError({
        ...inputFor("/admin/update-user", actor, target),
        requestedRole,
      });
      if (actor === "admin" && target === "superadmin") {
        expect(error).toMatchObject({ statusCode: 403 });
        return;
      }
      expect(error).toBeInstanceOf(APIError);
      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: { message: CLOSED_MESSAGE },
      });
    },
  );

  it.each(["admin", "superadmin"] as const)(
    "actor %s updating other fields without a role is still allowed",
    (actor) => {
      expect(
        caughtError({
          ...inputFor("/admin/update-user", actor, "user"),
          requestedRole: null,
        }),
      ).toBeNull();
    },
  );
});
