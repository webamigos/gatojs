import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDevtoolsStream } from "../use-console-stream";

class FakeEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

function Probe() {
  return <p>{useDevtoolsStream()}</p>;
}

beforeEach(() => {
  Object.defineProperty(window, "EventSource", {
    configurable: true,
    writable: true,
    value: FakeEventSource,
  });
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(() => new Promise<Response>(() => undefined)),
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, "EventSource");
});

describe("useDevtoolsStream before any status event", () => {
  it("reads connecting on the client", () => {
    render(<Probe />);

    expect(screen.getByText("connecting")).toBeTruthy();
  });
});
