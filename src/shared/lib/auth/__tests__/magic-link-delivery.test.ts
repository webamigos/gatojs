// @vitest-environment node
import type { GenericEndpointContext } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockLogger } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn() },
    invitation: { findFirst: vi.fn() },
    verification: { create: vi.fn() },
  },
  mockEnv: {
    APP_URL: "http://localhost:3000/",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
  },
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  env: mockEnv,
  signupFieldDefinitions: [],
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import type { SendCoreMail } from "../email-verification";
import { createSendMagicLink } from "../magic-link-delivery";

const NOW = new Date("2026-12-20T10:00:00.000Z");
const INVITATION = "11111111-1111-4111-8111-111111111111";

const sentProps: unknown[] = [];

const deliveringSend: SendCoreMail = async (_request, send) => {
  await send(
    {
      sendEmail: async (message: { props: unknown }) => {
        sentProps.push(message.props);
        return { ok: true, queued: false, id: "m1" };
      },
    } as never,
    { magicLinkEmail: "magic-link-template" } as never,
    "en",
  );
};

function endpointContext(): GenericEndpointContext {
  return {
    context: {
      internalAdapter: {
        findVerificationValue: async () => null,
        reserveVerificationValue: async () => true,
      },
    },
    request: new Request("http://localhost:3000/api/auth/sign-in/magic-link"),
  } as unknown as GenericEndpointContext;
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

beforeEach(() => {
  sentProps.length = 0;
  mockLogger.error.mockReset();
  mockPrisma.user.findUnique.mockReset();
  mockPrisma.invitation.findFirst.mockReset();
  mockPrisma.verification.create.mockReset();
  mockPrisma.user.findUnique.mockResolvedValue({
    banned: null,
    banExpires: null,
  });
  mockPrisma.invitation.findFirst.mockResolvedValue(null);
  mockPrisma.verification.create.mockResolvedValue({});
});

describe("createSendMagicLink with APP_URL ending in a slash", () => {
  it("mails a landing URL without a double slash", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: deliveringSend,
      now: () => NOW,
    });

    await sendMagicLink(
      {
        email: "known@example.com",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
        token: "tok123",
      },
      endpointContext(),
    );
    await flush();

    expect(sentProps).toEqual([
      {
        signInUrl:
          "http://localhost:3000/en/magic-link?token=tok123&next=%2Fsettings",
        expiresInMinutes: 15,
      },
    ]);
  });
});

describe("createSendMagicLink when the detached delivery rejects", () => {
  it("logs the masked address and the error name when send() rejects, and does not throw", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: async () => {
        throw new TypeError("smtp exploded for known@example.com");
      },
      now: () => NOW,
    });

    await expect(
      sendMagicLink(
        {
          email: "known@example.com",
          url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
          token: "tok123",
        },
        endpointContext(),
      ),
    ).resolves.toBeUndefined();
    await flush();

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Sign-in link not delivered",
      { to: "kn***@example.com", err: "TypeError" },
    );
  });

  it("logs the error as unknown when send() rejects with a non-Error value", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: () => Promise.reject("boom"),
      now: () => NOW,
    });

    await expect(
      sendMagicLink(
        {
          email: "known@example.com",
          url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
          token: "tok123",
        },
        endpointContext(),
      ),
    ).resolves.toBeUndefined();
    await flush();

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Sign-in link not delivered",
      { to: "kn***@example.com", err: "unknown" },
    );
  });

  it("logs the masked address and the error name when the invitation-hint write rejects, and mails nothing", async () => {
    mockPrisma.invitation.findFirst.mockResolvedValue({ id: INVITATION });
    mockPrisma.verification.create.mockRejectedValue(
      new RangeError("database down"),
    );
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: deliveringSend,
      now: () => NOW,
    });

    await expect(
      sendMagicLink(
        {
          email: "known@example.com",
          url: `http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Faccept-invitation%2F${INVITATION}`,
          token: "tok123",
        },
        endpointContext(),
      ),
    ).resolves.toBeUndefined();
    await flush();

    expect(sentProps).toEqual([]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Sign-in link not delivered",
      { to: "kn***@example.com", err: "RangeError" },
    );
  });
});

describe("createSendMagicLink when the eligibility read fails", () => {
  it("logs the request failure with the masked address and the error name, and does not throw", async () => {
    mockPrisma.user.findUnique.mockRejectedValue(
      new SyntaxError("connection reset"),
    );
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: deliveringSend,
      now: () => NOW,
    });

    await expect(
      sendMagicLink(
        {
          email: "known@example.com",
          url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
          token: "tok123",
        },
        endpointContext(),
      ),
    ).resolves.toBeUndefined();
    await flush();

    expect(sentProps).toEqual([]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Sign-in link request failed",
      { to: "kn***@example.com", err: "SyntaxError" },
    );
  });

  it("logs the request failure as unknown when the eligibility read rejects with a non-Error value", async () => {
    mockPrisma.user.findUnique.mockRejectedValue("connection reset");
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: deliveringSend,
      now: () => NOW,
    });

    await expect(
      sendMagicLink(
        {
          email: "known@example.com",
          url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
          token: "tok123",
        },
        endpointContext(),
      ),
    ).resolves.toBeUndefined();
    await flush();

    expect(sentProps).toEqual([]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Sign-in link request failed",
      { to: "kn***@example.com", err: "unknown" },
    );
  });
});

describe("createSendMagicLink when send() resolves", () => {
  it("logs the masked address when send() never asks for a mail", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: async () => {},
      now: () => NOW,
    });

    await sendMagicLink(
      {
        email: "known@example.com",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
        token: "tok123",
      },
      endpointContext(),
    );
    await flush();

    expect(mockLogger.error.mock.calls).toEqual([
      ["[AUTH] Sign-in link not delivered", { to: "kn***@example.com" }],
    ]);
  });

  it("logs the masked address when the mail provider refuses the mail", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: async (_request, send) => {
        await send(
          { sendEmail: async () => ({ ok: false }) } as never,
          { magicLinkEmail: "magic-link-template" } as never,
          "en",
        );
      },
      now: () => NOW,
    });

    await sendMagicLink(
      {
        email: "known@example.com",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
        token: "tok123",
      },
      endpointContext(),
    );
    await flush();

    expect(mockLogger.error.mock.calls).toEqual([
      ["[AUTH] Sign-in link not delivered", { to: "kn***@example.com" }],
    ]);
  });

  it("logs no error when the mail is delivered", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: deliveringSend,
      now: () => NOW,
    });

    await sendMagicLink(
      {
        email: "known@example.com",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
        token: "tok123",
      },
      endpointContext(),
    );
    await flush();

    expect(sentProps).toHaveLength(1);
    expect(mockLogger.error.mock.calls).toEqual([]);
  });
});

describe("createSendMagicLink without an endpoint context", () => {
  it("mails nothing, logs no error and does not throw", async () => {
    const sendMagicLink = createSendMagicLink({
      expiresInMinutes: 15,
      send: deliveringSend,
      now: () => NOW,
    });

    await expect(
      sendMagicLink({
        email: "known@example.com",
        url: "http://localhost:3000/api/auth/magic-link/verify?token=tok123&callbackURL=%2Fsettings",
        token: "tok123",
      }),
    ).resolves.toBeUndefined();
    await flush();

    expect(sentProps).toEqual([]);
    expect(mockLogger.error.mock.calls).toEqual([]);
  });
});
