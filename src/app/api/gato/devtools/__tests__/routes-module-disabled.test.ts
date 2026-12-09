// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const { guardMock } = vi.hoisted(() => ({ guardMock: vi.fn() }));

vi.mock("@/features/devtools/services/guard", () => ({
  guardDevtoolsRequest: guardMock,
  devtoolsNotFound: () => new Response("not found", { status: 404 }),
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    {
      key: "devtools",
      public: true,
      nav: [],
      routePrefixes: ["/gato-devtools"],
    },
  ];
  return {
    modules: applyGatoConfig(modules, {
      modules: { devtools: { enabled: false } },
    }),
  };
});

import { DELETE as deleteEntries, GET as getEntries } from "../entries/route";
import { POST as postSession } from "../session/route";
import { GET as getSnapshot } from "../snapshot/route";
import { GET as getStream } from "../stream/route";

type Handler = (request: Request) => Promise<Response>;

const ROUTES: [string, string, string, Handler][] = [
  ["POST session", "session", "POST", postSession],
  ["GET stream", "stream", "GET", getStream],
  ["GET entries", "entries", "GET", getEntries],
  ["DELETE entries", "entries", "DELETE", deleteEntries],
  ["GET snapshot", "snapshot", "GET", getSnapshot],
];

beforeEach(() => {
  guardMock.mockReset();
  guardMock.mockResolvedValue({ ok: true, sessionId: "s", loopback: true });
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("TARGET_ENV", "local");
  vi.stubEnv("GATO_DEVTOOLS", "true");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("routes with the devtools module disabled in the config", () => {
  it.each(ROUTES)(
    "answers %s with 404 before the guard runs",
    async (_label, path, method, handler) => {
      const response = await handler(
        new Request(`http://localhost:3000/api/gato/devtools/${path}`, {
          method,
          headers: { host: "localhost:3000" },
        }),
      );

      expect(response.status).toBe(404);
      expect(guardMock).not.toHaveBeenCalled();
    },
  );
});
