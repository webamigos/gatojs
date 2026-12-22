import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { received } = vi.hoisted(() => ({ received: [] as AnyDomainEvent[] }));

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "account.profile-updated": {
          id: "probe.profile-updated",
          run: (event: AnyDomainEvent) => {
            received.push(event);
          },
        },
      },
    },
  ],
}));

import { POST } from "@/app/api/auth/[...all]/route";
import { auth } from "@/shared/lib/auth";
import { authClient } from "@/shared/lib/auth/client";
import { prisma } from "@/shared/lib/prisma";
import {
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const REFUSAL = {
  code: "ACCOUNT_PAGE_ONLY",
  message: "This change is only available on the account page",
};

let userId: string;
let cookie: string;

function requestTo(
  path: string,
  init: { method?: string; contentType?: string; body?: string } = {},
): Request {
  const method = init.method ?? "POST";
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      cookie,
      origin: ORIGIN,
      "content-type": init.contentType ?? "application/json",
    },
    body:
      method === "GET"
        ? undefined
        : (init.body ?? JSON.stringify({ name: "Anna" })),
  });
}

async function expectAnnUnchanged(): Promise<void> {
  expect(
    await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true, image: true },
    }),
  ).toEqual({ name: "Ann", image: null });
  expect(received).toEqual([]);
}

beforeEach(async () => {
  await resetDatabase();
  received.length = 0;
  ({ id: userId } = await createUser({ email: "ann@a.example" }));
  await prisma.user.update({ where: { id: userId }, data: { name: "Ann" } });
  const session = await createSession({ userId, activeOrganizationId: null });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  cookie = signed.split(";")[0] ?? "";
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a direct HTTP call to /update-user with a valid session", () => {
  it.each([
    { name: "Anna" },
    { image: "https://cdn.example.com/a.png" },
    { name: "Ann" },
    { data: { name: "Anna" } },
    {},
  ])(
    "with the body %j is refused with 403, writes nothing and emits nothing",
    async (body) => {
      const response = await auth.handler(
        requestTo("/api/auth/update-user", { body: JSON.stringify(body) }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(REFUSAL);
      await expectAnnUnchanged();
    },
  );

  it("is refused by the app's own auth route", async () => {
    const response = await POST(requestTo("/api/auth/update-user"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(REFUSAL);
    await expectAnnUnchanged();
  });

  it("is refused for authClient.updateUser", async () => {
    const result = await authClient.updateUser({
      name: "Anna",
      fetchOptions: {
        baseURL: `${ORIGIN}/api/auth`,
        customFetchImpl: async (input, init) => {
          const headers = new Headers(init?.headers);
          headers.set("cookie", cookie);
          headers.set("origin", ORIGIN);
          return auth.handler(new Request(input, { ...init, headers }));
        },
      },
    });

    expect(result.data).toBeNull();
    expect(result.error).toMatchObject({ status: 403, ...REFUSAL });
    await expectAnnUnchanged();
  });
});

describe("other spellings of the /update-user address", () => {
  it.each([
    "/api/auth/update-user?name=Anna",
    "/api/auth/./update-user",
    "/api/auth/sign-out/../update-user",
  ])(
    "%s reaches the endpoint and is refused with ACCOUNT_PAGE_ONLY",
    async (path) => {
      const response = await auth.handler(requestTo(path));

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(REFUSAL);
      await expectAnnUnchanged();
    },
  );

  it.each([
    "/api/auth/update-user/",
    "/api/auth//update-user",
    "/api/auth/update-user//",
    "/api/auth/update%2Duser",
    "/api/auth/%75pdate-user",
    "/api/auth/UPDATE-USER",
    "/api/auth/update-user/x",
    "/API/auth/update-user",
    "/en/api/auth/update-user",
    "/auth/update-user",
    "/update-user",
  ])("%s is not found and writes nothing", async (path) => {
    const response = await auth.handler(requestTo(path));

    expect(response.status).toBe(404);
    await expectAnnUnchanged();
  });

  it.each(["GET", "PUT", "PATCH"])(
    "the method %s is not found and writes nothing",
    async (method) => {
      const response = await auth.handler(
        requestTo("/api/auth/update-user", { method }),
      );

      expect(response.status).toBe(404);
      await expectAnnUnchanged();
    },
  );

  it.each([
    ["application/x-www-form-urlencoded", "name=Anna"],
    ["text/plain", '{"name":"Anna"}'],
  ])("a %s body is refused and writes nothing", async (contentType, body) => {
    const response = await auth.handler(
      requestTo("/api/auth/update-user", { contentType, body }),
    );

    expect(response.status).toBe(415);
    await expectAnnUnchanged();
  });
});

describe("a server call of auth.api.updateUser", () => {
  it("with the session headers and no request succeeds and emits one event", async () => {
    const result = await auth.api.updateUser({
      body: { name: "Anna" },
      headers: new Headers({ cookie }),
    });

    expect(result).toEqual({ status: true });
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true },
      }),
    ).toEqual({ name: "Anna" });
    expect(received).toMatchObject([
      {
        name: "account.profile-updated",
        payload: { userId, fields: ["name"] },
      },
    ]);
  });
});
