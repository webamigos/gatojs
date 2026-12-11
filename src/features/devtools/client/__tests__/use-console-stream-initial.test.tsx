import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDevtoolsStream } from "../use-console-stream";

class FakeEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

const rendered: string[] = [];

function Probe() {
  const status = useDevtoolsStream();
  rendered.push(status);
  return <p>{status}</p>;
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
  it("renders connecting on the very first client render", () => {
    rendered.length = 0;

    render(<Probe />);

    expect(rendered[0]).toBe("connecting");
  });

  it("renders connecting at first when the browser has no EventSource", () => {
    Reflect.deleteProperty(window, "EventSource");
    rendered.length = 0;

    render(<Probe />);

    expect(rendered).toEqual(["connecting"]);
    expect(screen.getByText("connecting")).toBeTruthy();
  });

  it("reads connecting on the client", () => {
    render(<Probe />);

    expect(screen.getByText("connecting")).toBeTruthy();
  });
});
