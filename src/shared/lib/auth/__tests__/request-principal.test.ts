// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  currentRequestPrincipal,
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "../request-principal";

const BASIA: RequestPrincipal = {
  channel: "mcp",
  userId: "user-basia",
  organizationId: "org-a",
  accountRole: "user",
  credentialId: "client-1",
  scopes: ["mcp:read"],
  correlationId: "0190a000-0000-7000-8000-000000000001",
};

const ANNA: RequestPrincipal = {
  channel: "mcp",
  userId: "user-anna",
  organizationId: "org-b",
  accountRole: "admin",
  credentialId: "client-2",
  scopes: ["mcp:read", "mcp:write"],
  correlationId: "0190a000-0000-7000-8000-000000000002",
};

function deferred() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe("currentRequestPrincipal", () => {
  it("is null when nothing set a principal", () => {
    expect(currentRequestPrincipal()).toBeNull();
  });

  it("gives every field of the principal inside the run", () => {
    expect(
      runWithRequestPrincipal(BASIA, () => currentRequestPrincipal()),
    ).toStrictEqual({
      channel: "mcp",
      userId: "user-basia",
      organizationId: "org-a",
      accountRole: "user",
      credentialId: "client-1",
      scopes: ["mcp:read"],
      correlationId: "0190a000-0000-7000-8000-000000000001",
    });
  });

  it("is still the principal after an await, and null once the run ended", async () => {
    const seen = await runWithRequestPrincipal(BASIA, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return currentRequestPrincipal();
    });

    expect(seen).toStrictEqual(BASIA);
    expect(currentRequestPrincipal()).toBeNull();
  });
});

describe("runWithRequestPrincipal", () => {
  it("returns the result of a synchronous function", () => {
    expect(runWithRequestPrincipal(BASIA, () => 42)).toBe(42);
  });

  it("passes a thrown error on and leaves no principal behind", () => {
    expect(() =>
      runWithRequestPrincipal(BASIA, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(currentRequestPrincipal()).toBeNull();
  });

  it("passes a rejection on and leaves no principal behind", async () => {
    await expect(
      runWithRequestPrincipal(BASIA, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(currentRequestPrincipal()).toBeNull();
  });

  it("makes a nested principal current, then the outer one again", () => {
    const seen = runWithRequestPrincipal(BASIA, () => {
      const inner = runWithRequestPrincipal(ANNA, () =>
        currentRequestPrincipal(),
      );
      return { inner, outerAfter: currentRequestPrincipal() };
    });

    expect(seen).toStrictEqual({ inner: ANNA, outerAfter: BASIA });
    expect(currentRequestPrincipal()).toBeNull();
  });

  it("restores the outer principal after a nested asynchronous run", async () => {
    const seen = await runWithRequestPrincipal(BASIA, async () => {
      const inner = await runWithRequestPrincipal(ANNA, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return currentRequestPrincipal();
      });
      return { inner, outerAfter: currentRequestPrincipal() };
    });

    expect(seen).toStrictEqual({ inner: ANNA, outerAfter: BASIA });
  });

  it("restores the outer principal after a nested run threw", () => {
    const outerAfter = runWithRequestPrincipal(BASIA, () => {
      expect(() =>
        runWithRequestPrincipal(ANNA, () => {
          throw new Error("inner");
        }),
      ).toThrow("inner");
      return currentRequestPrincipal();
    });

    expect(outerAfter).toStrictEqual(BASIA);
  });

  it("keeps two parallel requests and the code outside them apart", async () => {
    const gate = deferred();
    const readAfterGate = async () => {
      await gate.promise;
      return currentRequestPrincipal();
    };

    const first = runWithRequestPrincipal(BASIA, readAfterGate);
    const second = runWithRequestPrincipal(ANNA, readAfterGate);
    const outside = readAfterGate();
    gate.release();

    await expect(first).resolves.toStrictEqual(BASIA);
    await expect(second).resolves.toStrictEqual(ANNA);
    await expect(outside).resolves.toBeNull();
  });
});
