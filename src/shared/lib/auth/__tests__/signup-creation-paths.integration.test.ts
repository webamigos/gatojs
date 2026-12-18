import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server-registry.generated")>();
  const { emailOTP, genericOAuth, magicLink } =
    await import("better-auth/plugins");
  return {
    ...actual,
    authPlugins: [
      magicLink({ sendMagicLink: async () => undefined }),
      emailOTP({ sendVerificationOTP: async () => undefined }),
      genericOAuth({
        config: [
          {
            providerId: "okta",
            clientId: "client-id",
            clientSecret: "client-secret",
            authorizationUrl: "https://okta.invalid/authorize",
            tokenUrl: "https://okta.invalid/token",
          },
        ],
      }),
    ],
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  ADMIN_CREATION_PATHS,
  SELF_SERVICE_CREATION_PATHS,
} from "@/features/auth/services/signup-policy";

function endpointPaths(): string[] {
  return Object.values(auth.api).map(
    (endpoint) => (endpoint as { path?: string }).path ?? "",
  );
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("creation path classification against the endpoints of better-auth 1.7.30", () => {
  it("the listed creation paths are the reviewed ones", () => {
    expect([...SELF_SERVICE_CREATION_PATHS, ...ADMIN_CREATION_PATHS]).toEqual([
      "/sign-up/email",
      "/sign-in/social",
      "/callback/:id",
      "/oauth2/callback/:providerId",
      "/magic-link/verify",
      "/sign-in/email-otp",
      "/admin/create-user",
    ]);
  });

  it.each([
    "/sign-up/email",
    "/sign-in/social",
    "/callback/:id",
    "/magic-link/verify",
    "/sign-in/email-otp",
    "/admin/create-user",
  ])(
    "%s is an endpoint of the production instance with magicLink, emailOTP and genericOAuth",
    (pattern) => {
      expect(endpointPaths()).toContain(pattern);
    },
  );

  it("genericOAuth providers finish on the shared /callback/:id endpoint, which is self-service", () => {
    const paths = endpointPaths();

    expect(paths).toContain("/callback/:id");
    expect(paths.filter((path) => path.startsWith("/oauth2/"))).toEqual([]);
  });
});
