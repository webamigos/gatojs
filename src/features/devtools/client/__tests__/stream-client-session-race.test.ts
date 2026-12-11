import { describe, expect, it, vi } from "vitest";
import { createEntryStore } from "../../contracts/entry-store";
import { connectDevtoolsStream } from "../stream-client";

class SilentEventSource {
  static instances: SilentEventSource[] = [];

  constructor(public url: string) {
    SilentEventSource.instances.push(this);
  }

  addEventListener() {}

  close() {}
}

describe("devtools stream client session opening", () => {
  it("sends one session request when two connections start before the first reply", async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetchFake = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    const deps = {
      fetch: fetchFake,
      EventSource: SilentEventSource,
      store: createEntryStore({ maxEntries: 100 }),
      onStatus: () => undefined,
    } as unknown as Parameters<typeof connectDevtoolsStream>[0];

    const first = connectDevtoolsStream(deps);
    first.close();
    const second = connectDevtoolsStream(deps);

    answer(new Response(JSON.stringify({ epoch: "e1" }), { status: 200 }));
    await vi.waitFor(() => {
      expect(SilentEventSource.instances).toHaveLength(1);
    });

    expect(fetchFake).toHaveBeenCalledTimes(1);
    second.close();
  });
});
