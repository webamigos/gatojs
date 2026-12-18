import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  ADMIN_CREATION_PATHS,
  SELF_SERVICE_CREATION_PATHS,
  chooseInvitation,
  classifyCreationPath,
  pathMatches,
  type PendingInvitation,
} from "../signup-policy";

const INV_A: PendingInvitation = {
  id: "11111111-1111-4111-8111-111111111111",
  organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  role: "member",
  createdAt: new Date("2026-12-10T00:00:00.000Z"),
};

const INV_B: PendingInvitation = {
  id: "22222222-2222-4222-8222-222222222222",
  organizationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  role: "admin",
  createdAt: new Date("2026-12-12T00:00:00.000Z"),
};

const INV_OTHER_ID = "33333333-3333-4333-8333-333333333333";

const segment = fc.stringMatching(/^[a-z0-9-]{1,12}$/);

describe("creation path lists", () => {
  it("self-service creation paths are exactly the six reviewed endpoints", () => {
    expect(SELF_SERVICE_CREATION_PATHS).toEqual([
      "/sign-up/email",
      "/sign-in/social",
      "/callback/:id",
      "/oauth2/callback/:providerId",
      "/magic-link/verify",
      "/sign-in/email-otp",
    ]);
  });

  it("the only admin creation path is /admin/create-user", () => {
    expect(ADMIN_CREATION_PATHS).toEqual(["/admin/create-user"]);
  });
});

describe("pathMatches", () => {
  it.each([
    ["/callback/:id", "/callback/google", true],
    ["/callback/:id", "/callback/", false],
    ["/callback/:id", "/callback/a/b", false],
    ["/callback/:id", "/callback/:id", true],
    ["/sign-up/email", "/sign-up/emailx", false],
    ["/sign-up/email", "/sign-up/email", true],
    ["/sign-up/email", "/sign-up", false],
    ["/sign-up/email", "/sign-up/email/", false],
    ["/callback/:id", "/callback", false],
    ["/callback/:id", "/callbacks/google", false],
    ["/oauth2/callback/:providerId", "/oauth2/callback/okta", true],
    ["/oauth2/callback/:providerId", "/oauth2/callback//", false],
  ])("pathMatches(%j, %j) is %s", (pattern, path, expected) => {
    expect(pathMatches(pattern, path)).toBe(expected);
  });

  test.prop([fc.array(segment, { minLength: 1, maxLength: 5 })])(
    "a pattern without parameters matches itself",
    (segments) => {
      const path = `/${segments.join("/")}`;
      expect(pathMatches(path, path)).toBe(true);
    },
  );

  test.prop([segment, segment])(
    "a parameter segment matches any single non-empty segment",
    (prefix, value) => {
      expect(pathMatches(`/${prefix}/:id`, `/${prefix}/${value}`)).toBe(true);
    },
  );

  test.prop([segment, segment, segment])(
    "a parameter segment never matches two segments",
    (prefix, first, second) => {
      expect(
        pathMatches(`/${prefix}/:id`, `/${prefix}/${first}/${second}`),
      ).toBe(false);
    },
  );

  test.prop([segment, fc.array(segment, { minLength: 1, maxLength: 3 })])(
    "a static pattern never matches a longer path",
    (head, tail) => {
      expect(pathMatches(`/${head}`, `/${head}/${tail.join("/")}`)).toBe(false);
    },
  );

  test.prop([segment])(
    "a parameter segment never matches an empty segment",
    (prefix) => {
      expect(pathMatches(`/${prefix}/:id`, `/${prefix}/`)).toBe(false);
    },
  );
});

describe("classifyCreationPath", () => {
  it.each([
    "/sign-up/email",
    "/sign-in/social",
    "/callback/google",
    "/oauth2/callback/okta",
    "/magic-link/verify",
    "/sign-in/email-otp",
  ])("%j is self-service", (path) => {
    expect(classifyCreationPath(path)).toBe("self-service");
  });

  it("/admin/create-user is admin-created", () => {
    expect(classifyCreationPath("/admin/create-user")).toBe("admin-created");
  });

  it.each([
    "/sign-in/anonymous",
    "/admin/update-user",
    "/admin/impersonate-user",
    "/admin/create-user/extra",
    "/sign-in/email",
    "/callback/",
    "/callback/a/b",
    "/test/create-user",
    "/",
    "",
  ])("%j is unknown", (path) => {
    expect(classifyCreationPath(path)).toBe("unknown");
  });

  it("an undefined path is unknown", () => {
    expect(classifyCreationPath(undefined)).toBe("unknown");
  });

  test.prop([segment.filter((value) => value !== "create-user")])(
    "no other /admin/ path is admin-created",
    (name) => {
      expect(classifyCreationPath(`/admin/${name}`)).toBe("unknown");
    },
  );

  test.prop([segment])("every /callback/<provider> is self-service", (id) => {
    expect(classifyCreationPath(`/callback/${id}`)).toBe("self-service");
  });
});

describe("chooseInvitation", () => {
  it("verified, candidates [INV_B, INV_A], no hint → the oldest, INV_A", () => {
    expect(
      chooseInvitation({
        emailVerified: true,
        hintedInvitationId: null,
        candidates: [INV_B, INV_A],
      }),
    ).toEqual(INV_A);
  });

  it("verified, hint INV_B → INV_B", () => {
    expect(
      chooseInvitation({
        emailVerified: true,
        hintedInvitationId: INV_B.id,
        candidates: [INV_B, INV_A],
      }),
    ).toEqual(INV_B);
  });

  it("verified, hint INV_OTHER that is not a candidate → the oldest candidate, INV_A", () => {
    expect(
      chooseInvitation({
        emailVerified: true,
        hintedInvitationId: INV_OTHER_ID,
        candidates: [INV_B, INV_A],
      }),
    ).toEqual(INV_A);
  });

  it("verified, no candidates → null", () => {
    expect(
      chooseInvitation({
        emailVerified: true,
        hintedInvitationId: INV_B.id,
        candidates: [],
      }),
    ).toBeNull();
  });

  it("verified, two candidates created at the same moment → the smaller id", () => {
    const sameMoment = new Date("2026-12-11T00:00:00.000Z");
    expect(
      chooseInvitation({
        emailVerified: true,
        hintedInvitationId: null,
        candidates: [
          { ...INV_B, createdAt: sameMoment },
          { ...INV_A, createdAt: sameMoment },
        ],
      }),
    ).toEqual({ ...INV_A, createdAt: sameMoment });
  });

  it("unverified, hint INV_B → INV_B", () => {
    expect(
      chooseInvitation({
        emailVerified: false,
        hintedInvitationId: INV_B.id,
        candidates: [INV_B, INV_A],
      }),
    ).toEqual(INV_B);
  });

  it("unverified, no hint → null even with candidates", () => {
    expect(
      chooseInvitation({
        emailVerified: false,
        hintedInvitationId: null,
        candidates: [INV_B, INV_A],
      }),
    ).toBeNull();
  });

  it("unverified, hint INV_OTHER that is not a candidate → null", () => {
    expect(
      chooseInvitation({
        emailVerified: false,
        hintedInvitationId: INV_OTHER_ID,
        candidates: [INV_B, INV_A],
      }),
    ).toBeNull();
  });

  const candidateArbitrary = fc.record({
    id: fc.uuid({ version: 4 }),
    organizationId: fc.uuid({ version: 4 }),
    role: fc.constantFrom("owner", "admin", "member"),
    createdAt: fc.date({
      min: new Date("2026-01-01T00:00:00.000Z"),
      max: new Date("2026-12-31T00:00:00.000Z"),
      noInvalidDate: true,
    }),
  });

  test.prop([
    fc.boolean(),
    fc.option(fc.uuid({ version: 4 }), { nil: null }),
    fc.array(candidateArbitrary, { maxLength: 5 }),
  ])(
    "the choice is null or one of the candidates",
    (emailVerified, hintedInvitationId, candidates) => {
      const chosen = chooseInvitation({
        emailVerified,
        hintedInvitationId,
        candidates,
      });
      expect(chosen === null || candidates.includes(chosen)).toBe(true);
    },
  );

  test.prop([
    fc.option(fc.uuid({ version: 4 }), { nil: null }),
    fc.array(candidateArbitrary, { maxLength: 5 }),
  ])(
    "an unverified email gets only the candidate whose id is the hint",
    (hintedInvitationId, candidates) => {
      const chosen = chooseInvitation({
        emailVerified: false,
        hintedInvitationId,
        candidates,
      });
      expect(chosen === null || chosen.id === hintedInvitationId).toBe(true);
    },
  );

  test.prop([
    fc.option(fc.uuid({ version: 4 }), { nil: null }),
    fc.array(candidateArbitrary, { minLength: 1, maxLength: 5 }),
  ])(
    "a verified email with at least one candidate always gets one",
    (hintedInvitationId, candidates) => {
      expect(
        chooseInvitation({
          emailVerified: true,
          hintedInvitationId,
          candidates,
        }),
      ).not.toBeNull();
    },
  );
});
