import { describe, expect, it } from "vitest";
import { github, google } from "better-auth/social-providers";
import type {
  AuthSettings,
  GatoSocialProvider,
} from "@/shared/lib/modules/gato-config-auth";
import { buildSocialProviders } from "../social-providers";

type Credentials = Parameters<typeof buildSocialProviders>[0]["credentials"];

const GOOGLE_EXAMPLE: GatoSocialProvider = {
  id: "google",
  hostedDomain: "example.com",
};

function settingsWith(
  providers: readonly GatoSocialProvider[],
  emailVerification: "off" | "required" = "off",
): AuthSettings {
  return {
    passwordMinLength: 8,
    passwordEnabled: true,
    sessionExpiresInSeconds: 604800,
    sessionUpdateAgeSeconds: 86400,
    organizationMemberLimit: 10000,
    emailVerification,
    socialProviders: providers,
    socialSignInForSuperadmin: false,
    magicLink: null,
    twoFactorEnabled: false,
  };
}

function credential(
  provider: GatoSocialProvider,
  clientId: string,
  clientSecret: string,
): Credentials[number] {
  return { provider, clientId, clientSecret };
}

function build(
  providers: readonly GatoSocialProvider[],
  credentials: Credentials,
  options: {
    emailVerification?: "off" | "required";
    requiredSignupField?: boolean;
  } = {},
) {
  return buildSocialProviders({
    settings: settingsWith(providers, options.emailVerification),
    credentials,
    requiredSignupField: options.requiredSignupField ?? false,
  }) as Record<string, Record<string, unknown> | undefined>;
}

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function unsignedIdToken(claims: Record<string, unknown>): string {
  return `${base64Url({ alg: "RS256", typ: "JWT" })}.${base64Url(claims)}.c2ln`;
}

async function authorizationScopes(url: URL | Promise<URL>): Promise<string[]> {
  return ((await url).searchParams.get("scope") ?? "").split(" ");
}

describe("buildSocialProviders option mapping", () => {
  it("maps a Google provider with a hosted domain to the better-auth options", () => {
    const result = build(
      [GOOGLE_EXAMPLE],
      [credential(GOOGLE_EXAMPLE, "id-g", "secret-g")],
    );
    const { disableSignUp, ...google } = result.google ?? {};

    expect(Object.keys(result)).toEqual(["google"]);
    expect(google).toEqual({
      clientId: "id-g",
      clientSecret: "secret-g",
      hd: "example.com",
      prompt: "select_account",
      disableImplicitSignUp: false,
      requireEmailVerification: false,
      mapProfileToUser: expect.any(Function),
    });
    expect(disableSignUp ?? false).toBe(false);
  });

  it("passes a configured Google prompt instead of the default", () => {
    const provider: GatoSocialProvider = { id: "google", prompt: "consent" };

    const result = build([provider], [credential(provider, "id-g", "s")]);

    expect(result.google?.prompt).toBe("consent");
    expect(result.google?.hd).toBeUndefined();
  });

  it("gives Microsoft the common tenant by default", () => {
    const provider: GatoSocialProvider = { id: "microsoft" };

    const result = build(
      [provider],
      [credential(provider, "id-m", "secret-m")],
    );

    expect(result.microsoft).toMatchObject({
      clientId: "id-m",
      clientSecret: "secret-m",
      tenantId: "common",
    });
  });

  it("passes a configured Microsoft tenant and prompt", () => {
    const provider: GatoSocialProvider = {
      id: "microsoft",
      tenantId: "organizations",
      prompt: "login",
    };

    const result = build([provider], [credential(provider, "id-m", "s")]);

    expect(result.microsoft).toMatchObject({
      tenantId: "organizations",
      prompt: "login",
    });
  });

  it("maps GitHub with its credentials and no Google or Microsoft keys", () => {
    const provider: GatoSocialProvider = { id: "github" };

    const result = build(
      [provider],
      [credential(provider, "id-h", "secret-h")],
    );

    expect(result.github).toMatchObject({
      clientId: "id-h",
      clientSecret: "secret-h",
      disableImplicitSignUp: false,
      requireEmailVerification: false,
    });
    expect(result.github?.hd).toBeUndefined();
    expect(result.github?.tenantId).toBeUndefined();
  });

  it("passes disableSignUp: true for a sign-in only provider", () => {
    const provider: GatoSocialProvider = { id: "github", disableSignUp: true };

    const result = build([provider], [credential(provider, "id-h", "s")]);

    expect(result.github?.disableSignUp).toBe(true);
  });

  it("requires a verified email on every provider when email verification is required", () => {
    const providers: GatoSocialProvider[] = [
      GOOGLE_EXAMPLE,
      { id: "github" },
      { id: "microsoft" },
    ];

    const result = build(
      providers,
      providers.map((provider) => credential(provider, "id", "secret")),
      { emailVerification: "required" },
    );

    expect(result.google?.requireEmailVerification).toBe(true);
    expect(result.github?.requireEmailVerification).toBe(true);
    expect(result.microsoft?.requireEmailVerification).toBe(true);
  });

  it("requires no verified email on any provider when email verification is off", () => {
    const providers: GatoSocialProvider[] = [GOOGLE_EXAMPLE, { id: "github" }];

    const result = build(
      providers,
      providers.map((provider) => credential(provider, "id", "secret")),
    );

    expect(result.google?.requireEmailVerification).toBe(false);
    expect(result.github?.requireEmailVerification).toBe(false);
  });

  it("disables implicit sign-up on every provider when a required sign-up field exists", () => {
    const providers: GatoSocialProvider[] = [GOOGLE_EXAMPLE, { id: "github" }];

    const result = build(
      providers,
      providers.map((provider) => credential(provider, "id", "secret")),
      { requiredSignupField: true },
    );

    expect(result.google?.disableImplicitSignUp).toBe(true);
    expect(result.github?.disableImplicitSignUp).toBe(true);
  });

  it("leaves implicit sign-up on for every provider without a required sign-up field", () => {
    const providers: GatoSocialProvider[] = [GOOGLE_EXAMPLE, { id: "github" }];

    const result = build(
      providers,
      providers.map((provider) => credential(provider, "id", "secret")),
      { requiredSignupField: false },
    );

    expect(result.google?.disableImplicitSignUp).toBe(false);
    expect(result.github?.disableImplicitSignUp).toBe(false);
  });

  it("leaves out a listed provider without credentials", () => {
    const githubProvider: GatoSocialProvider = { id: "github" };

    const result = build(
      [GOOGLE_EXAMPLE, githubProvider],
      [credential(GOOGLE_EXAMPLE, "id-g", "secret-g")],
    );

    expect(Object.keys(result)).toEqual(["google"]);
  });

  it("returns no provider for an empty list", () => {
    expect(Object.keys(build([], []))).toEqual([]);
  });
});

describe("buildSocialProviders scopes", () => {
  it("adds GitHub scopes to the defaults in the authorization URL built by better-auth", async () => {
    const provider: GatoSocialProvider = { id: "github", scopes: ["read:org"] };
    const result = build([provider], [credential(provider, "id-h", "s")]);

    expect(result.github?.scope).toEqual(["read:org"]);
    const scopes = await authorizationScopes(
      github(
        result.github as unknown as Parameters<typeof github>[0],
      ).createAuthorizationURL({
        state: "state-1",
        codeVerifier: "verifier-1".padEnd(43, "x"),
        redirectURI: "http://localhost:3000/api/auth/callback/github",
      }),
    );
    expect(scopes).toContain("read:user");
    expect(scopes).toContain("user:email");
    expect(scopes).toContain("read:org");
  });

  it("keeps openid, email and profile in the Google authorization URL when a scope is added", async () => {
    const provider: GatoSocialProvider = {
      id: "google",
      scopes: ["https://www.googleapis.com/auth/calendar.readonly"],
    };
    const result = build([provider], [credential(provider, "id-g", "s")]);

    const scopes = await authorizationScopes(
      google(
        result.google as unknown as Parameters<typeof google>[0],
      ).createAuthorizationURL({
        state: "state-1",
        codeVerifier: "verifier-1".padEnd(43, "x"),
        redirectURI: "http://localhost:3000/api/auth/callback/google",
      }),
    );
    expect(scopes).toContain("openid");
    expect(scopes).toContain("email");
    expect(scopes).toContain("profile");
    expect(scopes).toContain(
      "https://www.googleapis.com/auth/calendar.readonly",
    );
  });

  it("keeps the GitHub defaults when no scope is configured", async () => {
    const provider: GatoSocialProvider = { id: "github" };
    const result = build([provider], [credential(provider, "id-h", "s")]);

    const scopes = await authorizationScopes(
      github(
        result.github as unknown as Parameters<typeof github>[0],
      ).createAuthorizationURL({
        state: "state-1",
        codeVerifier: "verifier-1".padEnd(43, "x"),
        redirectURI: "http://localhost:3000/api/auth/callback/github",
      }),
    );
    expect(scopes).toContain("read:user");
    expect(scopes).toContain("user:email");
  });
});

describe("mapProfileToUser", () => {
  function mapperOf(id: "google" | "github") {
    const provider: GatoSocialProvider = { id };
    const result = build([provider], [credential(provider, "id", "secret")]);
    return result[id]?.mapProfileToUser as (
      profile: Record<string, unknown>,
    ) => Promise<Record<string, unknown>> | Record<string, unknown>;
  }

  it("normalizes the provider name before it reaches the user", async () => {
    const user = await mapperOf("google")({
      name: "  Ada\u0007 Lovelace ",
      email: "ada@example.com",
      image: "https://img.example.com/a.png",
    });

    expect(user.name).toBe("Ada Lovelace");
  });

  it("cuts a 300-character provider name to 100 characters", async () => {
    const user = await mapperOf("github")({
      name: "n".repeat(300),
      email: "ada@example.com",
    });

    expect(user.name).toBe("n".repeat(100));
  });

  it("falls back to the email local part for an empty provider name", async () => {
    const user = await mapperOf("github")({
      name: "",
      email: "ada@example.com",
    });

    expect(user.name).toBe("ada");
  });

  it("returns only name, email and image, never the rest of the profile", async () => {
    const user = await mapperOf("google")({
      name: "Ada",
      email: "ada@example.com",
      image: "https://img.example.com/a.png",
      locale: "pl",
      hd: "example.com",
      role: "superadmin",
      emailVerified: true,
      banned: false,
    });

    for (const key of Object.keys(user)) {
      expect(["name", "email", "image"]).toContain(key);
    }
  });

  it.each(["image", "picture", "avatar_url", "image_url"])(
    "takes the image from the %s field of the profile",
    async (field) => {
      const user = await mapperOf("google")({
        name: "Ada",
        email: "ada@example.com",
        [field]: "https://img.example.com/a.png",
      });

      expect(user.image).toBe("https://img.example.com/a.png");
    },
  );

  it("skips an image field that is not a string and takes the picture", async () => {
    const user = await mapperOf("google")({
      name: "Ada",
      email: "ada@example.com",
      image: 42,
      picture: "https://img.example.com/p.png",
    });

    expect(user.image).toBe("https://img.example.com/p.png");
  });

  it("maps a profile with an empty name and no email to an empty name and no image", async () => {
    const user = await mapperOf("github")({ name: "" });

    expect(user).toEqual({ name: "", image: null });
  });

  it("never keeps an http image", async () => {
    const user = await mapperOf("google")({
      name: "Ada",
      email: "ada@example.com",
      image: "http://img.example.com/a.png",
      picture: "http://img.example.com/a.png",
    });

    expect(user.image ?? null).toBeNull();
  });
});

describe("Google hosted domain through the better-auth provider built from the options", () => {
  const claims = {
    sub: "google-sub-1",
    email: "ada@example.com",
    email_verified: true,
    name: "  Ada\u0007 Lovelace ",
    picture: "https://img.example.com/a.png",
  };

  function googleProvider() {
    const result = build(
      [GOOGLE_EXAMPLE],
      [credential(GOOGLE_EXAMPLE, "id-g", "secret-g")],
    );
    return google(result.google as unknown as Parameters<typeof google>[0]);
  }

  it("refuses an ID token whose hd claim is another domain", async () => {
    const info = await googleProvider().getUserInfo({
      idToken: unsignedIdToken({ ...claims, hd: "other.com" }),
    });

    expect(info).toBeNull();
  });

  it("refuses an ID token without an hd claim", async () => {
    const info = await googleProvider().getUserInfo({
      idToken: unsignedIdToken(claims),
    });

    expect(info).toBeNull();
  });

  it("accepts an ID token of the configured domain and normalizes its name", async () => {
    const info = await googleProvider().getUserInfo({
      idToken: unsignedIdToken({ ...claims, hd: "example.com" }),
    });

    expect(info?.user.email).toBe("ada@example.com");
    expect(info?.user.name).toBe("Ada Lovelace");
  });
});
