// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentImport, runInImportScope } from "../import-scope";

const pause = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

afterEach(() => {
  vi.resetModules();
});

describe("the import scope", () => {
  it("is not active outside an import", () => {
    expect(currentImport()).toBeUndefined();
  });

  it.each([true, false])(
    "tells the code inside whether it is a dry run (%s) and starts its counters at zero",
    async (dryRun) => {
      const seen = await runInImportScope({ dryRun }, async () => ({
        ...currentImport(),
      }));

      expect(seen).toMatchObject({ dryRun, eventsDropped: 0, auditDropped: 0 });
    },
  );

  it("returns the result of the callback", async () => {
    await expect(
      runInImportScope({ dryRun: true }, async () => 42),
    ).resolves.toBe(42);
  });

  it("stays active across awaits and timers", async () => {
    const seen = await runInImportScope({ dryRun: false }, async () => {
      await Promise.resolve();
      await pause(5);
      return currentImport()?.dryRun;
    });

    expect(seen).toBe(false);
  });

  it("is active when a Prisma query returned by the callback starts", async () => {
    const seen: unknown[] = [];
    const lazyQuery = {
      then(resolve: (value: string) => void) {
        seen.push(currentImport()?.dryRun);
        resolve("row");
      },
    } as unknown as Promise<string>;

    await expect(
      runInImportScope({ dryRun: true }, () => lazyQuery),
    ).resolves.toBe("row");
    expect(seen).toEqual([true]);
  });

  it("is not active after the import", async () => {
    await runInImportScope({ dryRun: false }, async () => undefined);

    expect(currentImport()).toBeUndefined();
  });

  it("is not active after an import that failed", async () => {
    await expect(
      runInImportScope({ dryRun: false }, async () => {
        await pause(1);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(currentImport()).toBeUndefined();
  });

  it("does not leak into work that runs next to it", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const running = runInImportScope({ dryRun: false }, () => held);

    const outside = currentImport();
    await pause(5);
    const later = currentImport();
    release();
    await running;

    expect([outside, later]).toEqual([undefined, undefined]);
  });

  it("keeps two parallel imports apart", async () => {
    const run = (dryRun: boolean, delay: number) =>
      runInImportScope({ dryRun }, async () => {
        await pause(delay);
        return currentImport()?.dryRun;
      });

    await expect(Promise.all([run(true, 10), run(false, 5)])).resolves.toEqual([
      true,
      false,
    ]);
  });

  it("is kept on globalThis under its own registered symbol", async () => {
    const [store, scope, current] = await runInImportScope(
      { dryRun: true },
      async (active) => {
        const shared: unknown = Reflect.get(
          globalThis,
          Symbol.for("gatojs.import-scope"),
        );
        return [
          shared,
          active,
          shared instanceof AsyncLocalStorage ? shared.getStore() : undefined,
        ];
      },
    );

    expect(store).toBeInstanceOf(AsyncLocalStorage);
    expect(current).toBe(scope);
  });

  it("is shared by every copy of the module in one process", async () => {
    vi.resetModules();
    const copy = await import("../import-scope");

    expect(copy.currentImport).not.toBe(currentImport);
    await expect(
      runInImportScope(
        { dryRun: true },
        async () => copy.currentImport()?.dryRun,
      ),
    ).resolves.toBe(true);
  });
});
