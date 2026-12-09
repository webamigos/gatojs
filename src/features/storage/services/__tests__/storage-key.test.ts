import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  assertKeyInScope,
  globalScope,
  namespacePrefix,
  organizationScope,
  parseStorageKey,
  storageKey,
} from "../storage-key";
import { InvalidStorageKeyError, StorageScopeError } from "../storage-errors";

const O1 = organizationScope({ organizationId: "org1" });
const G = globalScope();

describe("scopes", () => {
  it("organizationScope builds an organization scope", () => {
    expect(O1).toEqual({ kind: "organization", organizationId: "org1" });
  });

  it("globalScope builds a global scope", () => {
    expect(G).toEqual({ kind: "global" });
  });
});

describe("storageKey", () => {
  it("builds an organization key with a nested path", () => {
    expect(storageKey(O1, "exports", "2026/12/report.csv")).toBe(
      "orgs/org1/exports/2026/12/report.csv",
    );
  });

  it("builds a global key", () => {
    expect(storageKey(G, "avatars", "u1.png")).toBe("global/avatars/u1.png");
  });

  it("builds the shape uploads writes today", () => {
    expect(storageKey(O1, "editor-image", "0b9c.png")).toBe(
      "orgs/org1/editor-image/0b9c.png",
    );
  });

  it("accepts dots, dashes and underscores inside a segment", () => {
    expect(storageKey(O1, "exports", "a_b-c.d..e/v1.2.tar.gz")).toBe(
      "orgs/org1/exports/a_b-c.d..e/v1.2.tar.gz",
    );
  });

  it("accepts upper case and digit-first path segments and organization ids", () => {
    expect(
      storageKey(organizationScope({ organizationId: "9Org" }), "x", "7A/B"),
    ).toBe("orgs/9Org/x/7A/B");
  });

  it.each([
    "../orgs/org2/x",
    "a/../b",
    "a//b",
    "/a",
    "a/",
    "a\\b",
    "a\u0000b",
    "a%2e%2e/b",
    "",
    ".hidden",
    ".",
    "..",
    "a/./b",
    "a/.hidden",
    "a b",
    "-a",
    "_a",
  ])("rejects path %j", (path) => {
    expect(() => storageKey(O1, "exports", path)).toThrow(
      InvalidStorageKeyError,
    );
    expect(() => storageKey(G, "exports", path)).toThrow(
      InvalidStorageKeyError,
    );
  });

  it.each(["Exports", "a/b", "", "1abc", "-x", "a_b", "a.b", "exportS", "a b"])(
    "rejects namespace %j",
    (namespace) => {
      expect(() => storageKey(O1, namespace, "a.csv")).toThrow(
        InvalidStorageKeyError,
      );
      expect(() => storageKey(G, namespace, "a.csv")).toThrow(
        InvalidStorageKeyError,
      );
    },
  );

  it("accepts a namespace of 63 characters and rejects 64", () => {
    const sixtyThree = `a${"b".repeat(62)}`;
    expect(storageKey(O1, sixtyThree, "x")).toBe(`orgs/org1/${sixtyThree}/x`);
    expect(() => storageKey(O1, `${sixtyThree}b`, "x")).toThrow(
      InvalidStorageKeyError,
    );
  });

  it("accepts a namespace with digits and dashes after the first letter", () => {
    expect(storageKey(O1, "a1-b2", "x")).toBe("orgs/org1/a1-b2/x");
  });

  it.each(["", "a/b", "..", ".", "org 1", ".org", "a%b", "a\\b", "a\u0000b"])(
    "rejects organizationId %j",
    (organizationId) => {
      expect(() =>
        storageKey(organizationScope({ organizationId }), "exports", "a.csv"),
      ).toThrow(InvalidStorageKeyError);
    },
  );

  it("accepts a path segment of 128 characters and rejects 129", () => {
    const max = "a".repeat(128);
    expect(storageKey(O1, "exports", max)).toBe(`orgs/org1/exports/${max}`);
    expect(() => storageKey(O1, "exports", `${max}a`)).toThrow(
      InvalidStorageKeyError,
    );
    expect(() => storageKey(O1, "exports", `x/${max}a`)).toThrow(
      InvalidStorageKeyError,
    );
  });

  it("accepts an organizationId of 128 characters and rejects 129", () => {
    const max = "o".repeat(128);
    expect(
      storageKey(organizationScope({ organizationId: max }), "exports", "a"),
    ).toBe(`orgs/${max}/exports/a`);
    expect(() =>
      storageKey(
        organizationScope({ organizationId: `${max}o` }),
        "exports",
        "a",
      ),
    ).toThrow(InvalidStorageKeyError);
  });

  it("accepts a key of 1024 bytes and rejects 1025", () => {
    const seg = "a".repeat(128);
    const base = `${Array(7).fill(seg).join("/")}/`;
    const ok = `${base}${"b".repeat(103)}`;
    const tooLong = `${base}${"b".repeat(104)}`;
    expect(storageKey(O1, "exports", ok)).toBe(`orgs/org1/exports/${ok}`);
    expect(storageKey(O1, "exports", ok)).toHaveLength(1024);
    expect(() => storageKey(O1, "exports", tooLong)).toThrow(
      InvalidStorageKeyError,
    );
  });

  it("measures the 1024-byte limit on the whole key including the global prefix", () => {
    const seg = "a".repeat(128);
    const base = `${Array(7).fill(seg).join("/")}/`;
    const ok = `${base}${"b".repeat(106)}`;
    expect(storageKey(G, "exports", ok)).toHaveLength(1024);
    expect(() => storageKey(G, "exports", `${ok}b`)).toThrow(
      InvalidStorageKeyError,
    );
  });
});

describe("parseStorageKey", () => {
  it("parses an organization key", () => {
    expect(parseStorageKey("orgs/org1/exports/2026/12/report.csv")).toEqual({
      scope: { kind: "organization", organizationId: "org1" },
      namespace: "exports",
      path: "2026/12/report.csv",
    });
  });

  it("parses a global key", () => {
    expect(parseStorageKey("global/avatars/u1.png")).toEqual({
      scope: { kind: "global" },
      namespace: "avatars",
      path: "u1.png",
    });
  });

  it.each([
    "orgs/org1/exports",
    "orgs/org1",
    "orgs",
    "global",
    "global/avatars",
    "misc/a/b",
    "misc/a/b/c",
    "x/orgs/o/n/p",
    "x/global/n/p",
    "orgs//exports/a",
    "orgs/org1/Exports/a",
    "",
    "orgs/org1/exports/../x",
    "orgs/org1/exports/a//b",
    "orgs/org1/exports/a/",
    "/orgs/org1/exports/a",
    "orgs/org1/exports/a\\b",
    "orgs/org1/exports/a%2eb",
    "global/Avatars/u1.png",
    "global/avatars/.hidden",
  ])("returns null for %j", (raw) => {
    expect(parseStorageKey(raw)).toBeNull();
  });
});

const segment = fc
  .stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/)
  .filter((s) => s !== "." && s !== "..");
const namespace = fc.stringMatching(/^[a-z][a-z0-9-]{0,19}$/);
const path = fc
  .array(segment, { minLength: 1, maxLength: 5 })
  .map((parts) => parts.join("/"));
const scope = fc.oneof(
  segment.map((organizationId) => organizationScope({ organizationId })),
  fc.constant(globalScope()),
);

describe("storage key round trip", () => {
  test.prop([scope, namespace, path])(
    "parseStorageKey inverts storageKey",
    (s, n, p) => {
      expect(parseStorageKey(storageKey(s, n, p))).toEqual({
        scope: s,
        namespace: n,
        path: p,
      });
    },
  );

  test.prop([segment, namespace, path])(
    "every organization key is in its own scope",
    (organizationId, n, p) => {
      const s = organizationScope({ organizationId });
      expect(() => assertKeyInScope(s, storageKey(s, n, p))).not.toThrow();
    },
  );

  test.prop([segment, segment, namespace, path])(
    "an organization key is never in another organization's scope",
    (a, b, n, p) => {
      fc.pre(a !== b);
      const key = storageKey(organizationScope({ organizationId: a }), n, p);
      expect(() =>
        assertKeyInScope(organizationScope({ organizationId: b }), key),
      ).toThrow(StorageScopeError);
    },
  );
});

describe("assertKeyInScope", () => {
  it("returns for a key inside the organization scope", () => {
    expect(assertKeyInScope(O1, "orgs/org1/exports/a.csv")).toBeUndefined();
  });

  it("throws StorageScopeError for another organization", () => {
    expect(() => assertKeyInScope(O1, "orgs/org2/exports/a.csv")).toThrow(
      StorageScopeError,
    );
  });

  it("does not let org1 match org10", () => {
    expect(() => assertKeyInScope(O1, "orgs/org10/exports/a.csv")).toThrow(
      StorageScopeError,
    );
  });

  it("does not let org10 match org1", () => {
    expect(() =>
      assertKeyInScope(
        organizationScope({ organizationId: "org10" }),
        "orgs/org1/exports/a.csv",
      ),
    ).toThrow(StorageScopeError);
  });

  it("throws for the bare organization prefix", () => {
    expect(() => assertKeyInScope(O1, "orgs/org1")).toThrow();
  });

  it("throws when an organization scope is given a global key", () => {
    expect(() => assertKeyInScope(O1, "global/avatars/u1.png")).toThrow(
      StorageScopeError,
    );
  });

  it("throws when the global scope is given an organization key", () => {
    expect(() => assertKeyInScope(G, "orgs/org1/exports/a.csv")).toThrow(
      StorageScopeError,
    );
  });

  it("returns for a key inside the global scope", () => {
    expect(assertKeyInScope(G, "global/avatars/u1.png")).toBeUndefined();
  });

  it("does not match the scope prefix in the middle of the key", () => {
    expect(() => assertKeyInScope(O1, "x/orgs/org1/exports/a.csv")).toThrow();
    expect(() => assertKeyInScope(G, "x/global/avatars/u1.png")).toThrow();
    expect(() =>
      assertKeyInScope(G, "orgs/org1/global/avatars/u1.png"),
    ).toThrow();
  });

  it("throws InvalidStorageKeyError for a traversal key, even when its prefix matches", () => {
    expect(() => assertKeyInScope(O1, "orgs/org1/../org2/x")).toThrow(
      InvalidStorageKeyError,
    );
  });

  it.each([
    "orgs/org1/exports/a//b",
    "orgs/org1/exports/a\\b",
    "orgs/org1/exports/a%2e%2e/b",
    "orgs/org1/exports/.hidden",
  ])("throws InvalidStorageKeyError for malformed key %j in scope", (key) => {
    expect(() => assertKeyInScope(O1, key)).toThrow(InvalidStorageKeyError);
  });

  it("throws InvalidStorageKeyError for a malformed global key", () => {
    expect(() => assertKeyInScope(G, "global/avatars/../x")).toThrow(
      InvalidStorageKeyError,
    );
  });
});

describe("namespacePrefix", () => {
  it("builds the organization namespace prefix with a trailing slash", () => {
    expect(
      namespacePrefix(organizationScope({ organizationId: "org1" }), "exports"),
    ).toBe("orgs/org1/exports/");
  });

  it("builds the global namespace prefix with a trailing slash", () => {
    expect(namespacePrefix(globalScope(), "avatars")).toBe("global/avatars/");
  });

  it.each(["org1/exports", "..", "a\\b", "", "org 1", ".org", "a".repeat(129)])(
    "throws StorageScopeError for the organization id %j",
    (organizationId) => {
      expect(() =>
        namespacePrefix({ kind: "organization", organizationId }, "exports"),
      ).toThrow(StorageScopeError);
    },
  );

  it.each(["Exports", "a/b", "", "1abc", "-x", "a".repeat(64)])(
    "throws InvalidStorageKeyError for the namespace %j",
    (namespace) => {
      expect(() =>
        namespacePrefix(
          organizationScope({ organizationId: "org1" }),
          namespace,
        ),
      ).toThrow(InvalidStorageKeyError);
    },
  );

  it("reports a bad organization id before a bad namespace", () => {
    expect(() =>
      namespacePrefix({ kind: "organization", organizationId: "a/b" }, "Bad"),
    ).toThrow(StorageScopeError);
  });
});
