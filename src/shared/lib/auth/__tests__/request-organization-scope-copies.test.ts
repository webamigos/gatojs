// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSharedStores } from "@/shared/lib/tenant-scope/__tests__/shared-stores.fixture";

const { withRequest, reactWithRequestScope } = await vi.hoisted(
  () => import("@/test/request-scope"),
);

vi.mock("react", async (importOriginal) =>
  reactWithRequestScope(await importOriginal<object>()),
);
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));

async function loadCopy() {
  vi.resetModules();
  return {
    ...(await import("../request-auth")),
    ...(await import("@/shared/lib/tenant-scope/request-organization")),
  };
}

let copyA: Awaited<ReturnType<typeof loadCopy>>;
let copyB: Awaited<ReturnType<typeof loadCopy>>;

beforeEach(async () => {
  clearSharedStores();
  copyA = await loadCopy();
  copyB = await loadCopy();
});

afterEach(() => {
  clearSharedStores();
  vi.resetModules();
});

describe("the organization of a render with several module copies in one process", () => {
  it("the copies are separate module instances", () => {
    expect(copyA.forgetRequestAuth).not.toBe(copyB.forgetRequestAuth);
  });

  it.each([
    ["first", () => copyA],
    ["second", () => copyB],
  ])(
    "is seen by the guard of every copy when the %s one knows it",
    async (_label, pick) => {
      const seen = await withRequest(async () => {
        const copy = pick();
        copy.rememberRequestOrganization(copy.requestAuthGeneration(), "org-a");
        return [
          copyA.currentRequestOrganization(),
          copyB.currentRequestOrganization(),
        ];
      });

      expect(seen).toEqual(["org-a", "org-a"]);
    },
  );
});
