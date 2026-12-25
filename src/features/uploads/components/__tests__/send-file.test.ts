import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendFile } from "../send-file";
import { FakeXmlHttpRequest } from "./fake-xml-http-request";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  vi.stubGlobal("XMLHttpRequest", FakeXmlHttpRequest);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sendFile", () => {
  it.each(["open", "setRequestHeader", "send"] as const)(
    "reports a lost connection and its time when the browser throws from %s",
    async (method) => {
      vi.spyOn(FakeXmlHttpRequest.prototype, method).mockImplementation(() => {
        vi.advanceTimersByTime(1250);
        throw new DOMException("refused", "InvalidStateError");
      });

      const { result } = sendFile({
        file: new File(["abcd"], "plan.ics"),
        purpose: "calendar",
        confirmation: undefined,
        onProgress: () => undefined,
      });

      expect(await result).toEqual({ type: "disconnected", afterMs: 1250 });
    },
  );
});
