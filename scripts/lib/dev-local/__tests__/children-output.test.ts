import { expect, it, vi } from "vitest";
import { startChildren } from "../children";

vi.mock("node:timers/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:timers/promises")>();
  return {
    ...real,
    setTimeout: (ms: number) =>
      ms < 100 ? real.setTimeout(ms) : new Promise(() => {}),
  };
});

it("ends as soon as the outputs are closed, without the whole wait for the last lines", async () => {
  const lines: string[] = [];

  const code = await startChildren(
    [
      {
        name: "reports",
        command: process.execPath,
        args: ["-e", "console.log('boom'); process.exitCode = 3;"],
      },
    ],
    { log: (line) => lines.push(line), error: (line) => lines.push(line) },
  );

  expect(code).toBe(3);
  expect(lines).toEqual(["[reports] boom"]);
});
