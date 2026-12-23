import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { notFound, redirect } from "next/navigation";

const { requireAccess, listKeys, sumCalls, log, managerProps } = vi.hoisted(
  () => ({
    requireAccess: vi.fn(),
    listKeys: vi.fn(),
    sumCalls: vi.fn(),
    log: vi.fn(),
    managerProps: vi.fn(),
  }),
);

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { debug: log, info: log, warn: log, error: log },
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: requireAccess,
}));
// WHY: vi.fn handles the rejections of the promises it returns, so each query returns its own promise.
vi.mock("@/features/api-keys/services/queries/api-key-queries", () => ({
  listApiKeysQuery: async () => listKeys(),
}));
vi.mock("@/features/api-keys/services/queries/call-log-queries", () => ({
  listApiKeyUsageQuery: async () => sumCalls(),
}));
vi.mock("@/features/api-keys/components/api-keys-manager", () => ({
  ApiKeysManager: (props: unknown) => {
    managerProps(props);
    return null;
  },
}));

import ApiKeysPage from "../page";

const KEYS = [{ id: "key-1", name: "CRM" }];
const USAGE = { "key-1": { calls: 42, limited: true } };

const unhandled = vi.fn();

function openPage() {
  return ApiKeysPage({ params: Promise.resolve({ locale: "en" }) });
}

function after<T>(delayMs: number, answer: () => T) {
  return () =>
    new Promise<T>((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(answer());
        } catch (error) {
          reject(error);
        }
      }, delayMs);
    });
}

function databaseError(): Error {
  const error = new Error("relation api_call_logs of org-secret is missing");
  error.name = "PrismaClientKnownRequestError";
  return error;
}

function watch(page: ReturnType<typeof openPage>) {
  const shown = vi.fn((element: Awaited<typeof page>) => {
    render(element);
  });
  const failed = vi.fn();
  page.then(shown, failed);
  return { shown, failed };
}

async function reportUnhandledRejections() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  process.on("unhandledRejection", unhandled);
  requireAccess.mockReset().mockResolvedValue({
    userId: "u1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
  });
  listKeys.mockReset().mockResolvedValue(KEYS);
  sumCalls.mockReset().mockResolvedValue(USAGE);
});

afterEach(() => {
  process.off("unhandledRejection", unhandled);
  vi.useRealTimers();
});

describe("the list of keys when the sum of calls fails", () => {
  it("is shown without the numbers", async () => {
    sumCalls.mockRejectedValue(databaseError());

    render(await openPage());

    expect(managerProps).toHaveBeenLastCalledWith({
      keys: [{ id: "key-1", name: "CRM" }],
      usage: null,
      impersonating: false,
    });
  });

  it("logs one line with the name of the error and nothing else of it", async () => {
    sumCalls.mockRejectedValue(databaseError());

    await openPage();

    expect(log).toHaveBeenCalledTimes(1);
    const [message, attributes, ...rest] = log.mock.calls[0];
    expect(message).toBe("[API] Call counts failed");
    expect(Object.values(attributes)).toEqual([
      "PrismaClientKnownRequestError",
    ]);
    expect(rest).toEqual([]);
  });

  it("logs nothing when the sum works", async () => {
    render(await openPage());

    expect(managerProps).toHaveBeenLastCalledWith({
      keys: [{ id: "key-1", name: "CRM" }],
      usage: { "key-1": { calls: 42, limited: true } },
      impersonating: false,
    });
    expect(log).not.toHaveBeenCalled();
  });
});

describe("an error that the page of keys must not hide", () => {
  it("is a failure of the list of keys", async () => {
    listKeys.mockRejectedValue(new Error("keys are unreadable"));

    await expect(openPage()).rejects.toThrow("keys are unreadable");
  });

  it("is a failure of the list of keys also when the sum fails", async () => {
    listKeys.mockRejectedValue(new Error("keys are unreadable"));
    sumCalls.mockRejectedValue(databaseError());

    await expect(openPage()).rejects.toThrow("keys are unreadable");
  });

  it("is a failure of the access check, and nothing is read", async () => {
    requireAccess.mockRejectedValue(new Error("session is unreadable"));

    await expect(openPage()).rejects.toThrow("session is unreadable");
    expect(listKeys).not.toHaveBeenCalled();
    expect(sumCalls).not.toHaveBeenCalled();
  });

  it("is a refusal of the access check", async () => {
    requireAccess.mockImplementation(async () => notFound());

    await expect(openPage()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
    expect(listKeys).not.toHaveBeenCalled();
  });

  it("is a redirect of the sum of calls", async () => {
    sumCalls.mockImplementation(async () => redirect("/sign-in"));

    await expect(openPage()).rejects.toMatchObject({
      digest: expect.stringMatching(/^NEXT_REDIRECT;[a-z]+;\/sign-in;/),
    });
    expect(log).not.toHaveBeenCalled();
  });

  it("is a refusal of the sum of calls", async () => {
    sumCalls.mockImplementation(async () => notFound());

    await expect(openPage()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
    expect(log).not.toHaveBeenCalled();
  });
});

describe("the time the page of keys waits for the sum of calls", () => {
  it("ends after 2,000 ms, and the list is shown without the numbers", async () => {
    sumCalls.mockImplementation(() => new Promise(() => {}));
    const { shown } = watch(openPage());

    await vi.advanceTimersByTimeAsync(1_999);
    expect(shown).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);

    expect(shown).toHaveBeenCalledTimes(1);
    expect(managerProps).toHaveBeenLastCalledWith({
      keys: [{ id: "key-1", name: "CRM" }],
      usage: null,
      impersonating: false,
    });
  });

  it("is long enough for a sum after 1,999 ms", async () => {
    sumCalls.mockImplementation(after(1_999, () => USAGE));
    const { shown } = watch(openPage());

    await vi.advanceTimersByTimeAsync(1_999);

    expect(shown).toHaveBeenCalledTimes(1);
    expect(managerProps).toHaveBeenLastCalledWith({
      keys: [{ id: "key-1", name: "CRM" }],
      usage: { "key-1": { calls: 42, limited: true } },
      impersonating: false,
    });
  });

  it("does not limit the list of keys", async () => {
    listKeys.mockImplementation(after(5_000, () => KEYS));
    sumCalls.mockImplementation(after(1_999, () => USAGE));
    const { shown, failed } = watch(openPage());

    await vi.advanceTimersByTimeAsync(4_999);
    expect(shown).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(failed).not.toHaveBeenCalled();
    expect(managerProps).toHaveBeenLastCalledWith({
      keys: [{ id: "key-1", name: "CRM" }],
      usage: { "key-1": { calls: 42, limited: true } },
      impersonating: false,
    });
  });

  it("leaves no unhandled rejection when the sum fails later", async () => {
    sumCalls.mockImplementation(
      after(3_000, () => {
        throw databaseError();
      }),
    );
    const { shown } = watch(openPage());

    await vi.advanceTimersByTimeAsync(2_001);
    expect(shown).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await reportUnhandledRejections();

    expect(unhandled).not.toHaveBeenCalled();
  });

  it("leaves no unhandled rejection when the list of keys fails before the sum does", async () => {
    listKeys.mockRejectedValue(new Error("keys are unreadable"));
    sumCalls.mockImplementation(
      after(1_000, () => {
        throw databaseError();
      }),
    );
    const { failed } = watch(openPage());

    await vi.advanceTimersByTimeAsync(3_000);
    await reportUnhandledRejections();

    expect(failed).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
