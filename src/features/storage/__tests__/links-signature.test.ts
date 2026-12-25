// @vitest-environment node
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytes } from "../services/__tests__/object-stream-contract";
import {
  APP_SECRET,
  CSV,
  getRequest,
  KEY,
  openLinksWorld,
  paramsOf,
  putRequest,
  tokenOf,
} from "./links-world";

const { signedWithTheSecret, comparison } = vi.hoisted(() => ({
  signedWithTheSecret: [] as Buffer[],
  comparison: { alwaysDifferent: false },
}));

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:crypto")>();
  const recording = {
    ...actual,
    createHmac: (...args: Parameters<typeof actual.createHmac>) => {
      const hmac = actual.createHmac(...args);
      const digest = hmac.digest.bind(hmac) as (encoding?: string) => unknown;
      if (String(args[1]) === process.env.BETTER_AUTH_SECRET) {
        hmac.digest = ((encoding?: BufferEncoding) => {
          const result = digest() as Buffer;
          signedWithTheSecret.push(result);
          return encoding === undefined ? result : result.toString(encoding);
        }) as typeof hmac.digest;
      }
      return hmac;
    },
    timingSafeEqual: (...args: Parameters<typeof actual.timingSafeEqual>) =>
      !comparison.alwaysDifferent && actual.timingSafeEqual(...args),
  };
  return { ...recording, default: recording };
});
vi.mock("@/modules.data.generated", () => ({
  modules: [{ key: "storage", nav: [], routePrefixes: [] }],
}));
vi.mock("@/env", () => ({
  env: {
    get APP_URL() {
      return process.env.APP_URL;
    },
    get BETTER_AUTH_SECRET() {
      return process.env.BETTER_AUTH_SECRET;
    },
  },
}));

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const OTHER_KEY = "orgs/org2/exports/a.csv";

// WHY: made with openssl from hand-written JSON, not by this code. Links that are
// already out look like this, so a change that breaks these tests breaks them.
const ISSUED_READ_LINK = [
  "eyJkaXJlY3Rpb24iOiJyZWFkIiwia2V5Ijoib3Jncy9vcmcxL2V4cG9ydHMvYS5jc3YiLCJleHBpcmVzQXQiOjE3OTgyMDA5MDB9",
  "O01Rsukdz-PstCkaVs-uGB6Su_LTtBGHPNwjqVNA4j0",
].join(".");
const ISSUED_WRITE_LINK = [
  "eyJkaXJlY3Rpb24iOiJ3cml0ZSIsImtleSI6Im9yZ3Mvb3JnMS9leHBvcnRzL2IuY3N2IiwiZXhwaXJlc0F0IjoxNzk4MjAwOTAwLCJjb250ZW50VHlwZSI6InRleHQvY3N2IiwibWF4Qnl0ZXMiOjV9",
  "p4Hh-pqYcmv6w31YE1PaMcLJ7MoNFkaRxV_DAWLfbmM",
].join(".");

type World = Awaited<ReturnType<typeof openLinksWorld>>;
type Loaded = Awaited<ReturnType<World["load"]>>;

let world: World;
let loaded: Loaded;
let token: string;

async function statusOf(candidate: string): Promise<number> {
  const response = await loaded.route.GET(getRequest("x"), paramsOf(candidate));
  await response.body?.cancel();
  return response.status;
}

async function acceptedOf(candidates: string[]): Promise<string[]> {
  const accepted: string[] = [];
  for (const candidate of candidates) {
    if ((await statusOf(candidate)) !== 404) {
      accepted.push(candidate);
    }
  }
  return accepted;
}

beforeEach(async () => {
  comparison.alwaysDifferent = false;
  signedWithTheSecret.length = 0;
  world = await openLinksWorld();
  loaded = await world.load();
  const { api, org1 } = loaded;
  const org2 = api.organizationScope({ organizationId: "org2" });
  await api.putObject(org1, KEY, bytes("one"), "text/csv");
  await api.putObject(org2, OTHER_KEY, bytes("two"), "text/csv");
  token = tokenOf((await api.createReadLink(org1, KEY)).url);
  expect(await statusOf(token)).toBe(200);
});

afterEach(async () => {
  await world.close();
});

describe("a token that was changed", () => {
  it("is refused for one changed character at every position", async () => {
    const changed = [...token].map(
      (character, index) =>
        `${token.slice(0, index)}${character === "A" ? "B" : "A"}${token.slice(index + 1)}`,
    );

    expect(await acceptedOf(changed)).toEqual([]);
  });

  it("is refused for every other last character", async () => {
    const changed = [...ALPHABET]
      .filter((character) => character !== token.at(-1))
      .map((character) => `${token.slice(0, -1)}${character}`);

    expect(await acceptedOf(changed)).toEqual([]);
  });

  it("is refused when it is longer, shorter or in another case", async () => {
    expect(
      await acceptedOf([
        `${token}A`,
        `${token}=`,
        `${token}.`,
        `${token} `,
        ` ${token}`,
        `${token}.${token}`,
        token.slice(0, -1),
        token.slice(1),
        token.slice(0, token.length / 2),
        token.toLowerCase(),
        token.toUpperCase(),
      ]),
    ).toEqual([]);
  });

  it("is refused when it is put together from the tokens of two links", async () => {
    const org2 = loaded.api.organizationScope({ organizationId: "org2" });
    const other = tokenOf(
      (await loaded.api.createReadLink(org2, OTHER_KEY)).url,
    );
    const mixed = [...token]
      .flatMap((_character, cut) => [
        `${token.slice(0, cut)}${other.slice(cut)}`,
        `${other.slice(0, cut)}${token.slice(cut)}`,
      ])
      .filter((candidate) => candidate !== token && candidate !== other);

    expect(await statusOf(other)).toBe(200);
    expect(mixed.length).toBeGreaterThan(0);
    expect(await acceptedOf(mixed)).toEqual([]);
  });

  it("is refused for a write, and nothing is stored", async () => {
    const write = tokenOf(
      (
        await loaded.api.createWriteLink(
          loaded.org1,
          "orgs/org1/exports/new.csv",
          CSV,
        )
      ).url,
    );
    const last = write.at(-1) === "A" ? "Q" : "A";

    const response = await loaded.route.PUT(
      putRequest("x", "abc", {
        "Content-Type": "text/csv",
        "Content-Length": "3",
      }),
      paramsOf(`${write.slice(0, -1)}${last}`),
    );

    expect(response.status).toBe(404);
    expect(await world.files()).toEqual([
      "orgs/org1/exports/a.csv",
      "orgs/org2/exports/a.csv",
    ]);
  });
});

describe("the key that signs a token", () => {
  it("belongs to the secret of the app", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "b".repeat(48));
    loaded = await world.load();

    expect(await statusOf(token)).toBe(404);

    vi.stubEnv("BETTER_AUTH_SECRET", APP_SECRET);
    loaded = await world.load();

    expect(await statusOf(token)).toBe(200);
  });

  it("is not the secret itself: a signature made with it is refused", async () => {
    const forged = [...token].flatMap((_character, cut) => {
      const start = token.slice(0, cut);
      const payload = start.replace(/[^A-Za-z0-9_-]$/, "");
      return [
        start,
        payload,
        Buffer.from(payload, "base64url").toString("utf8"),
        `gato:invitation-link:v1:${payload}`,
      ].flatMap((message) => {
        const signature = createHmac("sha256", APP_SECRET)
          .update(message)
          .digest();
        return [
          `${start}${signature.toString("base64url")}`,
          `${start}${signature.toString("hex")}`,
        ];
      });
    });

    expect(await acceptedOf(forged)).toEqual([]);
  });

  it("is not the secret itself, with any prefix of the signed text", async () => {
    signedWithTheSecret.length = 0;

    const { url } = await loaded.api.createReadLink(loaded.org1, KEY);

    const leaked = signedWithTheSecret.filter(
      (signature) =>
        url.includes(signature.toString("base64url")) ||
        url.includes(signature.toString("hex")),
    );
    expect(leaked).toEqual([]);
  });

  it("does not accept an invitation link", async () => {
    const { createInvitationLinkValue } =
      await import("@/shared/lib/auth/invitation-link");

    const invitation = createInvitationLinkValue({
      id: "11111111-1111-4111-8111-111111111111",
      email: "anna@example.com",
    });

    expect(await statusOf(invitation)).toBe(404);
  });
});

describe("a link that is already out", () => {
  async function putStatus(content: string, contentType: string) {
    const response = await loaded.route.PUT(
      putRequest("x", content, {
        "Content-Type": contentType,
        "Content-Length": String(content.length),
      }),
      paramsOf(ISSUED_WRITE_LINK),
    );
    return response.status;
  }

  it("still reads its object until 12:15 and not after", async () => {
    vi.setSystemTime(new Date("2026-12-25T12:14:59.999Z"));
    const response = await loaded.route.GET(
      getRequest("x"),
      paramsOf(ISSUED_READ_LINK),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("one");

    vi.setSystemTime(new Date("2026-12-25T12:15:01.000Z"));

    expect(await statusOf(ISSUED_READ_LINK)).toBe(404);
  });

  it("still writes its object, with its type and up to its size", async () => {
    expect(await putStatus("abcdef", "text/csv")).toBe(413);
    expect(await putStatus("abcde", "text/plain")).toBe(403);
    expect(await putStatus("abcde", "text/csv")).toBe(200);

    const stored = await loaded.api.getObject(
      loaded.org1,
      "orgs/org1/exports/b.csv",
    );
    expect(new TextDecoder().decode(stored?.body)).toBe("abcde");
  });

  it("no longer writes after 12:15", async () => {
    vi.setSystemTime(new Date("2026-12-25T12:15:01.000Z"));

    expect(await putStatus("abcde", "text/csv")).toBe(404);
  });
});

describe("the comparison of signatures", () => {
  it("is decided by timingSafeEqual", async () => {
    comparison.alwaysDifferent = true;

    expect(await statusOf(token)).toBe(404);
  });

  it("calls timingSafeEqual somewhere in the code of the module", () => {
    const storageModule = path.resolve(import.meta.dirname, "..");
    const callers = readdirSync(storageModule, {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => !file.includes("__tests__"))
      .filter((file) => /\btimingSafeEqual\(/.test(readFileSync(file, "utf8")));

    expect(callers).not.toEqual([]);
  });
});
