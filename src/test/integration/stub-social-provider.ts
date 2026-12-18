import type { BetterAuthPlugin } from "better-auth";
import { homePath } from "@/shared/lib/app/home-path";

export interface StubSocialProfile {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  image?: string;
}

export const STUB_AUTHORIZATION_HOST = "stub-provider.invalid";

// WHY: the profile is read on every callback, so a test can change it between flows on one auth instance.
export function stubSocialProvider(input: {
  id: string;
  profile: StubSocialProfile;
}): BetterAuthPlugin {
  const provider = {
    id: input.id,
    name: `Stub ${input.id}`,
    options: { verifyIdToken: async () => true },
    accountSubject: ({ profile }: { profile: { id: string } }) => profile.id,
    createAuthorizationURL({
      state,
      redirectURI,
    }: {
      state: string;
      redirectURI: string;
    }) {
      const url = new URL(`https://${STUB_AUTHORIZATION_HOST}/authorize`);
      url.searchParams.set("state", state);
      url.searchParams.set("redirect_uri", redirectURI);
      return url;
    },
    async validateAuthorizationCode() {
      return { accessToken: "stub-access-token", tokenType: "Bearer" };
    },
    async getUserInfo() {
      const { profile } = input;
      return {
        user: {
          id: profile.id,
          email: profile.email,
          name: profile.name,
          emailVerified: profile.emailVerified,
          image: profile.image,
        },
        data: { ...profile },
      };
    },
  };
  return {
    id: `stub-social-provider-${input.id}`,
    init(context) {
      context.socialProviders.push(
        provider as unknown as (typeof context.socialProviders)[number],
      );
    },
  };
}

type AuthHandler = (request: Request) => Promise<Response>;

export interface StubSignIn {
  start: Response;
  startBody: { url?: string; redirect?: boolean };
  callback: Response | null;
}

const ORIGIN = "http://localhost:3000";

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .join("; ");
}

export async function signInThroughStub(
  handler: AuthHandler,
  input: { provider: string; body?: Record<string, unknown> },
): Promise<StubSignIn> {
  const start = await handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        provider: input.provider,
        callbackURL: homePath(),
        errorCallbackURL: "/sign-in",
        disableRedirect: true,
        ...input.body,
      }),
    }),
  );
  const startBody = (await start.clone().json()) as StubSignIn["startBody"];
  if (!startBody.url) {
    return { start, startBody, callback: null };
  }
  const state = new URL(startBody.url).searchParams.get("state") ?? "";
  const callback = await handler(
    new Request(
      `${ORIGIN}/api/auth/callback/${input.provider}?code=stub-code&state=${encodeURIComponent(state)}`,
      { method: "GET", headers: { cookie: cookieHeader(start) } },
    ),
  );
  return { start, startBody, callback };
}
