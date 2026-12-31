// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { withRequest, reactWithRequestScope } = await vi.hoisted(
  () => import("@/test/request-scope"),
);

vi.mock("react", async (importOriginal) =>
  reactWithRequestScope(await importOriginal<object>()),
);
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));

import { currentRequestMemo, registerRequestMemo } from "../request-memo";
import { clearSharedStores } from "../tenant-scope/__tests__/shared-stores.fixture";

const memoWithoutReader = currentRequestMemo();

async function loadCopy() {
  vi.resetModules();
  await import("../auth/request-auth");
  return import("../request-memo");
}

describe("the memo of a request", () => {
  it("does not exist before somebody registers a reader, as in the worker", () => {
    expect(memoWithoutReader).toBeUndefined();
  });

  it("is what the registered reader gives at the moment of the question", () => {
    const first = new Map<string, unknown>([["page", 1]]);
    const second = new Map<string, unknown>([["page", 2]]);
    let current = first;
    registerRequestMemo(() => current);

    expect(currentRequestMemo()).toBe(first);
    current = second;
    expect(currentRequestMemo()).toBe(second);
  });
});

describe("the memo that request-auth registers", () => {
  it("is one map during a render, also for another copy of the code", async () => {
    clearSharedStores();
    const copyA = await loadCopy();
    const copyB = await loadCopy();
    expect(copyA.currentRequestMemo).not.toBe(copyB.currentRequestMemo);

    await withRequest(async () => {
      const memo = copyA.currentRequestMemo();
      memo?.set("projects.ai-summary", true);
      await Promise.resolve();

      expect(memo).toBeInstanceOf(Map);
      expect(copyA.currentRequestMemo()).toBe(memo);
      expect(copyB.currentRequestMemo()).toBe(memo);
      expect(copyB.currentRequestMemo()?.get("projects.ai-summary")).toBe(true);
    });
  });

  it("is a different map in another render", async () => {
    clearSharedStores();
    const { currentRequestMemo: memoOf } = await loadCopy();
    await withRequest(() => memoOf()?.set("projects.ai-summary", true));

    expect(await withRequest(() => memoOf()?.size)).toBe(0);
  });

  it("remembers nothing outside a render", async () => {
    clearSharedStores();
    const { currentRequestMemo: memoOf } = await loadCopy();
    memoOf()?.set("projects.ai-summary", true);

    expect(memoOf()?.size ?? 0).toBe(0);
  });
});
