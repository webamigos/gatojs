import { describe, expect, it } from "vitest";
import { isEventStream } from "../services/stream-end";

describe("an answer with its content type", () => {
  it.each([
    ["text/event-stream", true],
    ["text/event-stream; charset=utf-8", true],
    ["application/json", false],
    ["application/json; of=text/event-stream", false],
  ])("%s is a stream of events: %s", (contentType, expected) => {
    expect(
      isEventStream(
        new Response("", { headers: { "content-type": contentType } }),
      ),
    ).toBe(expected);
  });
});
