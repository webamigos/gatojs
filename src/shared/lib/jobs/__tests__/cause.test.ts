// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CAUSE_STORE_KEY = Symbol.for("gatojs.jobs-cause");

async function loadModuleCopy() {
  vi.resetModules();
  return import("../cause");
}

type ModuleCopy = Awaited<ReturnType<typeof loadModuleCopy>>;

function clearSharedCauseStore() {
  Reflect.deleteProperty(globalThis, CAUSE_STORE_KEY);
}

let copyA: ModuleCopy;
let copyB: ModuleCopy;

beforeEach(async () => {
  clearSharedCauseStore();
  copyA = await loadModuleCopy();
  copyB = await loadModuleCopy();
});

afterEach(() => {
  clearSharedCauseStore();
  vi.resetModules();
});

describe("runAsJobsFailedDelivery i currentJobCause", () => {
  it("poza dostarczeniem jobs.failed przyczyna to null", () => {
    expect(copyA.currentJobCause()).toBeNull();
  });

  it("wewnątrz callbacku przyczyna to jobs.failed, a wynik callbacku jest zwracany", () => {
    const result = copyA.runAsJobsFailedDelivery(() => ({
      cause: copyA.currentJobCause(),
    }));

    expect(result).toStrictEqual({ cause: "jobs.failed" });
  });

  it("po powrocie z callbacku przyczyna wraca do null", () => {
    copyA.runAsJobsFailedDelivery(() => undefined);

    expect(copyA.currentJobCause()).toBeNull();
  });

  it("przyczyna przetrwa await w asynchronicznym callbacku", async () => {
    const cause = await copyA.runAsJobsFailedDelivery(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return copyA.currentJobCause();
    });

    expect(cause).toBe("jobs.failed");
    expect(copyA.currentJobCause()).toBeNull();
  });

  it("wyjątek z callbacku przechodzi dalej, a przyczyna wraca do null", () => {
    expect(() =>
      copyA.runAsJobsFailedDelivery(() => {
        throw new Error("boom");
      }),
    ).toThrow("boom");

    expect(copyA.currentJobCause()).toBeNull();
  });

  it("przyczyna nie wycieka do równoległego łańcucha", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const inside = copyA.runAsJobsFailedDelivery(async () => {
      await gate;
      return copyA.currentJobCause();
    });
    const outside = (async () => {
      await Promise.resolve();
      return copyA.currentJobCause();
    })();
    release();

    await expect(outside).resolves.toBeNull();
    await expect(inside).resolves.toBe("jobs.failed");
  });
});

describe("flaga jobs.failed przy kilku kopiach modułu", () => {
  it("kopie są osobnymi instancjami modułu", () => {
    expect(copyA.runAsJobsFailedDelivery).not.toBe(
      copyB.runAsJobsFailedDelivery,
    );
    expect(copyA.currentJobCause).not.toBe(copyB.currentJobCause);
  });

  it("flaga ustawiona przez kopię A jest widoczna w kopii B", () => {
    expect(copyA.runAsJobsFailedDelivery(() => copyB.currentJobCause())).toBe(
      "jobs.failed",
    );
  });

  it("flaga ustawiona przez kopię B jest widoczna w kopii A", async () => {
    await expect(
      copyB.runAsJobsFailedDelivery(async () => {
        await Promise.resolve();
        return copyA.currentJobCause();
      }),
    ).resolves.toBe("jobs.failed");
  });

  it("magazyn leży na globalThis pod kluczem gatojs.jobs-cause jako AsyncLocalStorage", () => {
    copyA.runAsJobsFailedDelivery(() => copyA.currentJobCause());

    expect(Reflect.get(globalThis, CAUSE_STORE_KEY)).toBeInstanceOf(
      AsyncLocalStorage,
    );
  });

  it("kopia załadowana po zarejestrowaniu magazynu używa tego samego magazynu", async () => {
    const registered = copyA.runAsJobsFailedDelivery(() =>
      Reflect.get(globalThis, CAUSE_STORE_KEY),
    );
    const copyC = await loadModuleCopy();

    expect(Reflect.get(globalThis, CAUSE_STORE_KEY)).toBe(registered);
    expect(copyC.runAsJobsFailedDelivery(() => copyA.currentJobCause())).toBe(
      "jobs.failed",
    );
  });
});
