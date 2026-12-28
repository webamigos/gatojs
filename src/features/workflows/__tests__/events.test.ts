import { describe, expect, it } from "vitest";
import { events } from "../events";

const changed = events["workflows.waiting-mail-changed"];

describe("the event of a changed mail setting", () => {
  it.each([true, false])("carries only the new setting: %s", (enabled) => {
    expect(changed.parse({ enabled, email: "head@example.com" })).toEqual({
      enabled,
    });
  });

  it("needs the setting", () => {
    expect(changed.safeParse({}).success).toBe(false);
  });
});
