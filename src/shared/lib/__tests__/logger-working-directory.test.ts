// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("PWD", "/srv/billing-app");
  vi.stubEnv("OLDPWD", "/home/ada/projects");
  vi.stubEnv("DB_PWD", "correct-horse-battery");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("logs an error with the paths of its stack and without the secret", async () => {
  const { redactLogEntry } = await import("../logger");
  const err = new Error("cannot open /srv/billing-app/data");
  err.stack =
    "Error: correct-horse-battery\n    at open (file:///srv/billing-app/.worker/worker.mjs:12:3)";

  const { message, attributes } = redactLogEntry(
    "started in /home/ada/projects",
    { err },
  );

  expect(message).toBe("started in /home/ada/projects");
  expect((attributes?.err as Error).message).toBe(
    "cannot open /srv/billing-app/data",
  );
  expect((attributes?.err as Error).stack).toBe(
    "Error: [REDACTED:DB_PWD]\n    at open (file:///srv/billing-app/.worker/worker.mjs:12:3)",
  );
});
