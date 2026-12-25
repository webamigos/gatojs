import { describe, expect, it } from "vitest";
import { z } from "zod";
import { hasOpenObject } from "../open-output";

describe("an output that nothing has looked at yet", () => {
  it("is open when a schema made later lets other fields out", () => {
    expect(
      hasOpenObject(z.object({ file: z.lazy(() => z.looseObject({})) })),
    ).toBe(true);
    expect(hasOpenObject(z.lazy(() => z.looseObject({})))).toBe(true);
  });

  it("is closed when a schema made later lists its fields", () => {
    expect(
      hasOpenObject(
        z.object({ file: z.lazy(() => z.object({ id: z.string() })) }),
      ),
    ).toBe(false);
  });
});
