import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEVTOOLS_SINK_KEY } from "@/shared/lib/devtools/probe";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { useWindowSink } from "../use-console-stream";

function Probe() {
  return <p>{String(useWindowSink())}</p>;
}

afterEach(() => {
  removeDevtoolsSink();
});

describe("useWindowSink on the client", () => {
  it("returns true once the sink is installed", () => {
    render(<Probe />);

    expect(screen.getByText("true")).toBeTruthy();
    expect(
      (globalThis as Record<symbol, unknown>)[DEVTOOLS_SINK_KEY],
    ).toBeDefined();
  });

  it("removes the sink on unmount", () => {
    const { unmount } = render(<Probe />);

    unmount();

    expect(
      (globalThis as Record<symbol, unknown>)[DEVTOOLS_SINK_KEY],
    ).toBeUndefined();
  });
});
