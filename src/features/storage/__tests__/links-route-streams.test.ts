// @vitest-environment node
import { fstatSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepUntilTestEnds } from "@/test/keep-until-test-ends";
import { KEY, NOW, openLinksWorld, paramsOf, tokenOf } from "./links-world";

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

const realSetTimeout = setTimeout;
const unhandled = vi.fn<(reason: unknown) => void>();

let world: Awaited<ReturnType<typeof openLinksWorld>>;

beforeEach(async () => {
  process.on("unhandledRejection", unhandled);
  world = await openLinksWorld();
});

afterEach(async () => {
  await world.close();
  process.off("unhandledRejection", unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

function realDelay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    realSetTimeout(resolve, milliseconds);
  });
}

function inodeOf(descriptor: string): number | null {
  try {
    return fstatSync(Number(descriptor)).ino;
  } catch {
    return null;
  }
}

function timesTheObjectIsOpen(): number {
  const { ino } = statSync(path.join(world.root, KEY));
  return readdirSync("/dev/fd").filter(
    (descriptor) => inodeOf(descriptor) === ino,
  ).length;
}

async function readLinkOf(size: number) {
  const { api, org1, route } = await world.load();
  await api.putObject(org1, KEY, new Uint8Array(size).fill(97), "text/csv");
  const token = tokenOf((await api.createReadLink(org1, KEY)).url);
  return async (signal?: AbortSignal) => {
    const request = keepUntilTestEnds(
      new Request(`https://app.example.test/api/storage/links/${token}`, {
        signal,
      }),
    );
    return keepUntilTestEnds(await route.GET(request, paramsOf(token)));
  };
}

describe("the functions behind the route of the links", () => {
  it("are in link-route and not in the api of the module", async () => {
    const { api } = await world.load();
    const linkRoute = await import("../link-route");

    expect(Object.keys(linkRoute).sort()).toEqual([
      "answerLinkedRead",
      "answerLinkedWrite",
    ]);
    expect("answerLinkedRead" in api).toBe(false);
    expect("answerLinkedWrite" in api).toBe(false);
  });

  it("leave streamToCaller in the api of the module", async () => {
    const { api } = await world.load();

    expect(api).toHaveProperty("streamToCaller", expect.any(Function));
  });
});

describe("GET with a read link and the file of the object", () => {
  it("has closed a file of 1048576 bytes when the answer starts, before the caller reads", async () => {
    const get = await readLinkOf(1_048_576);

    const response = await get();
    await realDelay(50);

    expect(timesTheObjectIsOpen()).toBe(0);
    expect(response.headers.get("content-length")).toBe("1048576");
    expect((await response.arrayBuffer()).byteLength).toBe(1_048_576);
  });

  it("streams a file of 1048577 bytes and closes it after the last one", async () => {
    const get = await readLinkOf(1_048_577);

    const response = await get();
    const openedBeforeTheRead = timesTheObjectIsOpen();
    const content = await response.arrayBuffer();

    expect(openedBeforeTheRead).toBe(1);
    expect(content.byteLength).toBe(1_048_577);
    await vi.waitFor(() => expect(timesTheObjectIsOpen()).toBe(0));
  });

  it.each([6, 5_000_000])(
    "closes a file of %d bytes when the caller left before the call",
    async (size) => {
      const get = await readLinkOf(size);

      await get(AbortSignal.abort()).catch(() => null);

      await vi.waitFor(() => expect(timesTheObjectIsOpen()).toBe(0));
      await realDelay(20);
    },
  );

  it("closes a large file when the caller leaves before the first byte", async () => {
    const caller = new AbortController();
    const get = await readLinkOf(5_000_000);
    await get(caller.signal);
    expect(timesTheObjectIsOpen()).toBe(1);

    caller.abort();

    await vi.waitFor(() => expect(timesTheObjectIsOpen()).toBe(0));
    await realDelay(20);
  });

  it("closes a large file when the caller leaves in the middle", async () => {
    const caller = new AbortController();
    const get = await readLinkOf(5_000_000);
    const reader = (await get(caller.signal)).body!.getReader();
    await reader.read();
    expect(timesTheObjectIsOpen()).toBe(1);

    caller.abort();

    await vi.waitFor(() => expect(timesTheObjectIsOpen()).toBe(0));
    await realDelay(20);
  });

  it("closes a large file when the server cancels the body after a disconnect, even without the abort signal", async () => {
    const caller = new AbortController();
    const get = await readLinkOf(5_000_000);
    const response = await get(caller.signal);
    expect(timesTheObjectIsOpen()).toBe(1);

    await response.body!.cancel();

    await vi.waitFor(() => expect(timesTheObjectIsOpen()).toBe(0));
    expect(caller.signal.aborted).toBe(false);
    await realDelay(20);
  });

  it("closes a large file at 60 seconds without a byte taken, not at 59", async () => {
    const get = await readLinkOf(5_000_000);
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
        "performance",
      ],
      now: new Date(NOW),
    });
    const response = await get();
    await realDelay(100);

    await vi.advanceTimersByTimeAsync(59_000);
    await realDelay(50);
    const openAt59 = timesTheObjectIsOpen();
    await vi.advanceTimersByTimeAsync(1_000);
    await realDelay(50);

    expect(openAt59).toBe(1);
    expect(timesTheObjectIsOpen()).toBe(0);
    await expect(response.arrayBuffer()).rejects.toThrow();
  });
});
