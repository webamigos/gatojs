// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useDevtoolsStream } from "../use-console-stream";

function Probe() {
  return <span>{useDevtoolsStream()}</span>;
}

describe("useDevtoolsStream on the server", () => {
  it("reads connecting", () => {
    expect(renderToString(<Probe />)).toBe("<span>connecting</span>");
  });
});
