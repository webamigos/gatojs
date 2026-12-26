import { getEventListeners } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { orAbort } from "../or-abort";

describe("orAbort", () => {
  it("does not start the work when the signal is already aborted", async () => {
    const reason = new Error("stop");
    const work = vi.fn(async () => "done");

    await expect(orAbort(AbortSignal.abort(reason), work)).rejects.toBe(reason);
    expect(work).not.toHaveBeenCalled();
  });

  it("does not wait for the work after an abort and leaves no listener", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const ending = orAbort(controller.signal, () => new Promise(() => {}));

    controller.abort(reason);

    await expect(ending).rejects.toBe(reason);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});
