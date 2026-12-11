// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useNarrowPupil } from "../use-pupil";

function Probe() {
  return <span>{String(useNarrowPupil())}</span>;
}

describe("useNarrowPupil on the server", () => {
  it("reads false", () => {
    expect(renderToString(<Probe />)).toBe("<span>false</span>");
  });
});
