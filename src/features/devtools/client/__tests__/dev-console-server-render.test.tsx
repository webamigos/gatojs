// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";

describe("first server render", () => {
  it("renders nothing, with no panel and no button", () => {
    const html = renderToString(<DevConsole targetEnv="local" locale="en" />);

    expect(html).toBe("");
  });

  it("renders nothing in Polish either", () => {
    expect(renderToString(<DevConsole targetEnv="local" locale="pl" />)).toBe(
      "",
    );
  });
});
