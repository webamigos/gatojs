// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useWindowSink } from "../use-console-stream";

function Probe() {
  return <span>{String(useWindowSink())}</span>;
}

describe("useWindowSink on the server", () => {
  it("returns false", () => {
    expect(renderToString(<Probe />)).toBe("<span>false</span>");
  });
});
