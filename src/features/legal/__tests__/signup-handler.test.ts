// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { upsert } = vi.hoisted(() => ({ upsert: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { legalTermsAcceptance: { upsert } },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const BAD = { cookieCategories: [], consentVersion: 1, consentMaxAgeDays: 0 };
const BAD_ASKING_FOR_TERMS = {
  ...BAD,
  signupTermsAcceptance: true,
  termsVersion: 3,
};

const TERMS_VERSION_3 = {
  cookieCategories: [],
  consentVersion: 1,
  termsVersion: 3,
  signupTermsAcceptance: true,
};

async function signupFor(legalConfig: unknown) {
  vi.resetModules();
  vi.doMock("../legal.config", () => ({ legalConfig }));
  const { signupFields } = await import("../signup");
  const { signupHandler } = await import("../signup.server");
  const { LegalConfigError, LegalTermsOutdatedError } =
    await import("../legal-config");
  return {
    signupFields,
    LegalConfigError,
    LegalTermsOutdatedError,
    handle: (values: Record<string, unknown>) =>
      signupHandler({
        userId: "user-1",
        organizationId: "org-1",
        values,
        method: { kind: "password" },
        invitationId: null,
      }),
  };
}

beforeEach(() => {
  upsert.mockReset();
  upsert.mockResolvedValue({});
});

afterEach(() => {
  vi.doUnmock("../legal.config");
  vi.resetModules();
});

describe("legal sign-up fields with an invalid config", () => {
  it("keeps the required terms consent, with the default version", async () => {
    const { signupFields } = await signupFor(BAD_ASKING_FOR_TERMS);

    expect(signupFields).toHaveLength(1);
    expect(signupFields[0]).toMatchObject({
      id: "legal.terms",
      required: true,
      consent: { href: "/terms", version: 1 },
    });
  });

  it("marks the terms consent as unavailable when the config asks for the terms", async () => {
    const { signupFields } = await signupFor(BAD_ASKING_FOR_TERMS);

    expect(signupFields).toEqual([
      {
        id: "legal.terms",
        kind: "consent",
        label: "legal.signup-terms-label",
        required: true,
        consent: { href: "/terms", version: 1 },
        requiredMessage: "legal.signup-terms-required",
        unavailable: true,
      },
    ]);
  });

  it("declares no field when the config does not ask for the terms", async () => {
    const { signupFields } = await signupFor(BAD);

    expect(signupFields).toEqual([]);
  });
});

describe("legal sign-up fields with a valid config", () => {
  it("has no unavailable key on the terms consent", async () => {
    const { signupFields } = await signupFor(TERMS_VERSION_3);

    expect(signupFields).toHaveLength(1);
    expect(signupFields[0]).not.toHaveProperty("unavailable");
  });
});

describe("legal sign-up handler with an invalid config that asks for the terms", () => {
  it.each([
    ["an accepted version", { "legal.terms": 1 }],
    ["no value", {}],
  ])(
    "refuses the sign-up with %s and stores nothing",
    async (_name, values) => {
      const { handle, LegalConfigError } =
        await signupFor(BAD_ASKING_FOR_TERMS);

      const outcome = await handle(values).then(
        () => "resolved",
        (error: unknown) => error,
      );

      expect(outcome).toBeInstanceOf(LegalConfigError);
      expect((outcome as Error).message).toBe(
        "Invalid src/features/legal/legal.config.ts: consentMaxAgeDays: consentMaxAgeDays must be an integer from 1 to 395",
      );
      expect(upsert).not.toHaveBeenCalled();
    },
  );

  it("refuses the sign-up when only the value of signupTermsAcceptance is invalid", async () => {
    const { handle, LegalConfigError } = await signupFor({
      cookieCategories: [],
      consentVersion: 1,
      signupTermsAcceptance: "yes",
    });

    await expect(handle({ "legal.terms": 1 })).rejects.toBeInstanceOf(
      LegalConfigError,
    );
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("legal sign-up handler when the terms changed during the sign-up", () => {
  it.each([
    [2, "The accepted terms version 2 is not the current version 3"],
    [4, "The accepted terms version 4 is not the current version 3"],
  ])(
    "refuses accepted version %i with version 3 in force and stores nothing",
    async (accepted, message) => {
      const { handle, LegalTermsOutdatedError } =
        await signupFor(TERMS_VERSION_3);

      const outcome = await handle({ "legal.terms": accepted }).then(
        () => "resolved",
        (error: unknown) => error,
      );

      expect(upsert).not.toHaveBeenCalled();
      expect(outcome).toMatchObject({
        name: "LegalTermsOutdatedError",
        message,
      });
      expect(outcome).toBeInstanceOf(LegalTermsOutdatedError);
    },
  );
});

describe("legal sign-up handler that lets the sign-up through", () => {
  it("resolves and stores nothing when an invalid config does not ask for the terms", async () => {
    const { handle } = await signupFor(BAD);

    await expect(handle({})).resolves.toBeUndefined();

    expect(upsert).not.toHaveBeenCalled();
  });

  it("stores the accepted version once with a valid config", async () => {
    const { handle } = await signupFor(TERMS_VERSION_3);

    await expect(handle({ "legal.terms": 3 })).resolves.toBeUndefined();

    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0]?.[0]).toMatchObject({
      create: { userId: "user-1", version: 3, method: "password" },
    });
  });
});
