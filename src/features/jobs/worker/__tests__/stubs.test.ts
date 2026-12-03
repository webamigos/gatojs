// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WorkerUnavailableError } from "@/shared/lib/jobs/worker-unavailable-error";
import * as i18nRouting from "../stubs/i18n-routing";
import * as nextCache from "../stubs/next-cache";
import * as nextHeaders from "../stubs/next-headers";
import * as nextIntlNavigation from "../stubs/next-intl-navigation";
import * as nextIntlServer from "../stubs/next-intl-server";
import * as nextNavigation from "../stubs/next-navigation";
import * as serverOnly from "../stubs/server-only";

type Callable = (...args: unknown[]) => unknown;

function callable(module: object, name: string): Callable {
  const value = (module as Record<string, unknown>)[name];
  expect(typeof value).toBe("function");
  return value as Callable;
}

function thrownBy(fn: Callable, ...args: unknown[]): unknown {
  try {
    fn(...args);
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("worker stubs", () => {
  it("server-only is an empty module", () => {
    expect(Object.keys(serverOnly)).toStrictEqual([]);
  });

  it.each([
    [nextHeaders, "headers", "next/headers is not available in the worker"],
    [nextHeaders, "cookies", "next/headers is not available in the worker"],
    [
      nextNavigation,
      "notFound",
      "next/navigation is not available in the worker",
    ],
    [
      nextNavigation,
      "redirect",
      "next/navigation is not available in the worker",
    ],
    [
      nextIntlServer,
      "getLocale",
      "next-intl/server is not available in the worker",
    ],
    [
      nextIntlServer,
      "getTranslations",
      "next-intl/server is not available in the worker",
    ],
    [
      nextIntlNavigation,
      "createNavigation",
      "next-intl/navigation is not available in the worker",
    ],
    [i18nRouting, "redirect", "@/i18n/routing is not available in the worker"],
  ] as const)(
    "%#: calling %s throws WorkerUnavailableError with the module specifier",
    (module, name, message) => {
      const error = thrownBy(callable(module, name), "/");

      expect(error).toBeInstanceOf(WorkerUnavailableError);
      expect((error as Error).message).toBe(message);
    },
  );

  it("headers() throws synchronously or rejects with the stub error, never resolves", async () => {
    const fn = callable(nextHeaders, "headers");

    await expect(async () => fn()).rejects.toThrow(
      "next/headers is not available in the worker",
    );
  });

  it.each(["revalidatePath", "revalidateTag", "updateTag", "refresh"])(
    "next/cache %s is a no-op that returns undefined",
    (name) => {
      expect(callable(nextCache, name)("/")).toBeUndefined();
    },
  );

  it("revalidatePath('/') returns undefined", () => {
    expect(nextCache.revalidatePath("/")).toBeUndefined();
  });

  it("unstable_cache returns the very function it was given", () => {
    const loader = async () => 42;

    expect(nextCache.unstable_cache(loader)).toBe(loader);
  });

  it("unstable_cache with key parts and options still returns the function", () => {
    const loader = async (id: string) => id;

    expect(nextCache.unstable_cache(loader, ["users"], { tags: ["u"] })).toBe(
      loader,
    );
  });
});
