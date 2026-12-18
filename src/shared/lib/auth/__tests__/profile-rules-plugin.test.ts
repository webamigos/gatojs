// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAuthMiddleware } from "better-auth/api";
import { profileRulesPlugin } from "../profile-rules-plugin";

const ORIGIN = "http://localhost:3000";
const NAME_OF_100 = "a".repeat(100);
const NAME_OF_101 = "b".repeat(101);

type MemoryRow = Record<string, unknown>;
type MemoryDb = Record<string, MemoryRow[]>;

const wideningPlugin = {
  id: "test-widening",
  hooks: {
    before: [
      {
        matcher: (context: { path?: string }) =>
          context.path === "/update-user",
        handler: createAuthMiddleware(async (ctx) => {
          const body = ctx.body as Record<string, unknown>;
          if (typeof body.name !== "string") {
            return;
          }
          return { context: { body: { ...body, name: `${body.name}x` } } };
        }),
      },
    ],
  },
};

function buildAuth(db: MemoryDb, plugins: unknown[]) {
  return betterAuth({
    database: memoryAdapter(db),
    secret: "profile-rules-secret-".padEnd(48, "x"),
    baseURL: ORIGIN,
    emailAndPassword: { enabled: true },
    plugins: plugins as never[],
  });
}

function emptyDb(): MemoryDb {
  return { user: [], session: [], account: [], verification: [] };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

let db: MemoryDb;
let auth: ReturnType<typeof buildAuth>;

async function signUpAnn(
  instance: ReturnType<typeof buildAuth> = auth,
): Promise<Headers> {
  const result = await instance.api.signUpEmail({
    body: { name: "Ann", email: "ann@example.com", password: "password123" },
    returnHeaders: true,
  });
  const cookie = (result.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  return new Headers({ cookie });
}

function storedUser(email: string): MemoryRow | undefined {
  return db.user.find((row) => row.email === email);
}

async function postSignUp(body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  db = emptyDb();
  auth = buildAuth(db, [profileRulesPlugin]);
});

describe("profileRulesPlugin", () => {
  it("has the id gato-profile-rules", () => {
    expect(profileRulesPlugin.id).toBe("gato-profile-rules");
  });
});

describe("profileRulesPlugin on /sign-up/email", () => {
  it("refuses a 101-character name with 400 INVALID_NAME and creates no user", async () => {
    const response = await postSignUp({
      name: NAME_OF_101,
      email: "long@example.com",
      password: "password123",
    });

    expect(response.status).toBe(400);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ code: "INVALID_NAME" });
    expect(text).not.toContain(NAME_OF_101);
    expect(storedUser("long@example.com")).toBeUndefined();
    expect(db.user).toHaveLength(0);
  });

  it("refuses a name with a line break through the server API", async () => {
    const error = await rejection(
      auth.api.signUpEmail({
        body: {
          name: "Ann\nBob",
          email: "lines@example.com",
          password: "password123",
        },
      }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
    expect(db.user).toHaveLength(0);
  });

  it("refuses a name made only of spaces", async () => {
    const error = await rejection(
      auth.api.signUpEmail({
        body: {
          name: "   ",
          email: "blank@example.com",
          password: "password123",
        },
      }),
    );

    expect(error).toMatchObject({ body: { code: "INVALID_NAME" } });
    expect(db.user).toHaveLength(0);
  });

  it("accepts a 100-character name", async () => {
    await auth.api.signUpEmail({
      body: {
        name: NAME_OF_100,
        email: "edge@example.com",
        password: "password123",
      },
    });

    expect(storedUser("edge@example.com")?.name).toBe(NAME_OF_100);
  });

  it("stores the trimmed name", async () => {
    await auth.api.signUpEmail({
      body: {
        name: "  Anna  ",
        email: "anna@example.com",
        password: "password123",
      },
    });

    expect(storedUser("anna@example.com")?.name).toBe("Anna");
  });
});

describe("profileRulesPlugin on /update-user", () => {
  it("refuses a 101-character name with INVALID_NAME and keeps the stored name", async () => {
    const headers = await signUpAnn();

    const error = await rejection(
      auth.api.updateUser({ body: { name: NAME_OF_101 }, headers }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_NAME" },
    });
    expect(JSON.stringify((error as { body?: unknown }).body)).not.toContain(
      NAME_OF_101,
    );
    expect(storedUser("ann@example.com")?.name).toBe("Ann");
  });

  it("refuses a name with a control character", async () => {
    const headers = await signUpAnn();

    const error = await rejection(
      auth.api.updateUser({ body: { name: "Ann\u0007" }, headers }),
    );

    expect(error).toMatchObject({ body: { code: "INVALID_NAME" } });
    expect(storedUser("ann@example.com")?.name).toBe("Ann");
  });

  it("refuses a javascript image with INVALID_IMAGE and keeps the stored image", async () => {
    const headers = await signUpAnn();

    const error = await rejection(
      auth.api.updateUser({ body: { image: "javascript:alert(1)" }, headers }),
    );

    expect(error).toMatchObject({
      status: "BAD_REQUEST",
      statusCode: 400,
      body: { code: "INVALID_IMAGE" },
    });
    expect(storedUser("ann@example.com")?.image ?? null).toBeNull();
  });

  it("refuses an http image", async () => {
    const headers = await signUpAnn();

    const error = await rejection(
      auth.api.updateUser({
        body: { image: "http://cdn.example.com/a.png" },
        headers,
      }),
    );

    expect(error).toMatchObject({ body: { code: "INVALID_IMAGE" } });
    expect(storedUser("ann@example.com")?.image ?? null).toBeNull();
  });

  it("stores the trimmed name", async () => {
    const headers = await signUpAnn();

    await auth.api.updateUser({ body: { name: "  Anna  " }, headers });

    expect(storedUser("ann@example.com")?.name).toBe("Anna");
  });

  it("stores a valid https image and keeps the name when only the image changes", async () => {
    const headers = await signUpAnn();

    await auth.api.updateUser({
      body: { image: "https://cdn.example.com/a.png" },
      headers,
    });

    expect(storedUser("ann@example.com")).toMatchObject({
      name: "Ann",
      image: "https://cdn.example.com/a.png",
    });
  });

  it("accepts a 100-character name", async () => {
    const headers = await signUpAnn();

    await auth.api.updateUser({ body: { name: NAME_OF_100 }, headers });

    expect(storedUser("ann@example.com")?.name).toBe(NAME_OF_100);
  });
});

describe("profileRulesPlugin error messages", () => {
  it("refuses a bad name with the fixed English message", async () => {
    const headers = await signUpAnn();

    const error = await rejection(
      auth.api.updateUser({ body: { name: NAME_OF_101 }, headers }),
    );

    expect(error).toMatchObject({
      body: {
        code: "INVALID_NAME",
        message:
          "The name must be 1 to 100 characters long and must not contain control characters.",
      },
    });
  });

  it("refuses a bad image with the fixed English message", async () => {
    const headers = await signUpAnn();

    const error = await rejection(
      auth.api.updateUser({ body: { image: "javascript:alert(1)" }, headers }),
    );

    expect(error).toMatchObject({
      body: {
        code: "INVALID_IMAGE",
        message:
          "The image must be an https:// address of at most 2048 characters.",
      },
    });
  });
});

describe("profileRulesPlugin after a widening module plugin", () => {
  it("refuses a valid 100-character name that a module hook widened to 101", async () => {
    const instance = buildAuth(db, [wideningPlugin, profileRulesPlugin]);
    const headers = await signUpAnn(instance);

    const error = await rejection(
      instance.api.updateUser({ body: { name: NAME_OF_100 }, headers }),
    );

    expect(error).toMatchObject({ body: { code: "INVALID_NAME" } });
    expect(storedUser("ann@example.com")?.name).toBe("Ann");
  });

  it("lets a widened name through when it stays within the limit", async () => {
    const instance = buildAuth(db, [wideningPlugin, profileRulesPlugin]);
    const headers = await signUpAnn(instance);

    await instance.api.updateUser({ body: { name: "Ann" }, headers });

    expect(storedUser("ann@example.com")?.name).toBe("Annx");
  });
});
