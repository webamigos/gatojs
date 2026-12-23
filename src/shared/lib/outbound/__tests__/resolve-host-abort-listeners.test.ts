import { getEventListeners } from "node:events";
import { describe, expect, it } from "vitest";
import { hostResolver } from "../resolve-host";
import { FakeResolver, type FakeZone } from "./fake-resolver";

function resolve(zone: FakeZone, signal: AbortSignal) {
  const resolver = new FakeResolver(zone);
  const addresses = hostResolver({}, () => resolver.asResolver())(
    "hooks.example.com",
    { all: true, signal },
  );
  return { resolver, addresses };
}

describe("hostResolver: abort listeners on the given signal", () => {
  it("none is left after three successful lookups that share it", async () => {
    const { signal } = new AbortController();
    const zone: FakeZone = {
      resolve4: ["93.184.215.14"],
      resolve6: { code: "ENODATA" },
    };

    const answers = await Promise.all([
      resolve(zone, signal).addresses,
      resolve(zone, signal).addresses,
      resolve(zone, signal).addresses,
    ]);

    expect(answers).toEqual([
      [{ address: "93.184.215.14", family: 4 }],
      [{ address: "93.184.215.14", family: 4 }],
      [{ address: "93.184.215.14", family: 4 }],
    ]);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
  });

  it("none is left after a failed lookup", async () => {
    const { signal } = new AbortController();
    const { addresses } = resolve(
      { resolve4: { code: "ENOTFOUND" }, resolve6: { code: "ENOTFOUND" } },
      signal,
    );

    await expect(addresses).rejects.toBeInstanceOf(Error);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
  });

  it("none is left after an abort, which still cancels the queries once", async () => {
    const controller = new AbortController();
    const { addresses, resolver } = resolve(
      { resolve4: "hangs", resolve6: "hangs" },
      controller.signal,
    );
    const failure = addresses.catch((error: unknown) => error);

    controller.abort(new Error("stop"));

    expect(await failure).toBeInstanceOf(Error);
    expect(resolver.cancelCalls).toBe(1);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});
