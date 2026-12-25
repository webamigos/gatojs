// @vitest-environment node
import type { NextConfig } from "next";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  applyProjectNextConfig,
  ProjectNextConfigError,
  type ProjectNextConfig,
} from "../apply-project-next-config";

const GATO_HEADER_ENTRY = {
  source: "/(.*)",
  headers: [{ key: "X-Frame-Options", value: "DENY" }],
};

const API_HEADER_ENTRY = {
  source: "/api/(.*)",
  headers: [{ key: "X-Api", value: "1" }],
};

function gatoConfig(): NextConfig {
  return {
    output: "standalone",
    serverExternalPackages: ["bullmq", "ioredis"],
    transpilePackages: ["@gatojs/env"],
    async headers() {
      return [
        {
          source: "/(.*)",
          headers: [{ key: "X-Frame-Options", value: "DENY" }],
        },
      ];
    },
  };
}

const identity: ProjectNextConfig = (config) => config;

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("applyProjectNextConfig", () => {
  it("returns the GatoJS options unchanged for an identity hook", async () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      identity,
      "phase-development-server",
    );

    expect(result.output).toBe("standalone");
    expect(result.serverExternalPackages).toEqual(["bullmq", "ioredis"]);
    expect(result.transpilePackages).toEqual(["@gatojs/env"]);
    expect(await result.headers?.()).toEqual([GATO_HEADER_ENTRY]);
  });

  it("passes the GatoJS config and the phase to the hook", () => {
    const seen: { output?: unknown; packages?: unknown; phase?: string } = {};

    applyProjectNextConfig(
      gatoConfig(),
      (config, context) => {
        seen.output = config.output;
        seen.packages = config.serverExternalPackages;
        seen.phase = context.phase;
        return config;
      },
      "phase-production-build",
    );

    expect(seen).toEqual({
      output: "standalone",
      packages: ["bullmq", "ioredis"],
      phase: "phase-production-build",
    });
  });

  it("keeps the images option a hook adds", () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      (config) => ({
        ...config,
        images: {
          remotePatterns: [{ protocol: "https", hostname: "cdn.example.com" }],
        },
      }),
      "phase-development-server",
    );

    expect(result.images).toEqual({
      remotePatterns: [{ protocol: "https", hostname: "cdn.example.com" }],
    });
  });

  it('throws ProjectNextConfigError when the hook sets output to "export"', () => {
    const error = thrownBy(() =>
      applyProjectNextConfig(
        gatoConfig(),
        (config) => ({ ...config, output: "export" }),
        "phase-development-server",
      ),
    );

    expect(error).toBeInstanceOf(ProjectNextConfigError);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      'src/gato.next.ts: output must stay "standalone"',
    );
    expect((error as Error).name).toBe("ProjectNextConfigError");
  });

  it("throws when the hook removes output", () => {
    expect(() =>
      applyProjectNextConfig(
        gatoConfig(),
        (config) => ({ ...config, output: undefined }),
        "phase-development-server",
      ),
    ).toThrow('src/gato.next.ts: output must stay "standalone"');
  });

  it("throws ProjectNextConfigError when the hook replaces serverExternalPackages with sharp", () => {
    const error = thrownBy(() =>
      applyProjectNextConfig(
        gatoConfig(),
        (config) => ({ ...config, serverExternalPackages: ["sharp"] }),
        "phase-development-server",
      ),
    );

    expect(error).toBeInstanceOf(ProjectNextConfigError);
    expect((error as Error).message).toBe(
      "src/gato.next.ts: serverExternalPackages must keep bullmq, ioredis",
    );
  });

  it.each([
    ["only bullmq", ["bullmq"]],
    ["only ioredis", ["ioredis"]],
  ])(
    "throws when the hook keeps %s in serverExternalPackages",
    (_label, packages) => {
      expect(() =>
        applyProjectNextConfig(
          gatoConfig(),
          (config) => ({ ...config, serverExternalPackages: packages }),
          "phase-development-server",
        ),
      ).toThrow(
        "src/gato.next.ts: serverExternalPackages must keep bullmq, ioredis",
      );
    },
  );

  it("throws when the hook removes serverExternalPackages", () => {
    expect(() =>
      applyProjectNextConfig(
        gatoConfig(),
        (config) => ({ ...config, serverExternalPackages: undefined }),
        "phase-development-server",
      ),
    ).toThrow(
      "src/gato.next.ts: serverExternalPackages must keep bullmq, ioredis",
    );
  });

  it("accepts a hook that adds its own server external packages to GatoJS's", () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      (config) => ({
        ...config,
        serverExternalPackages: ["sharp", "ioredis", "bullmq"],
      }),
      "phase-development-server",
    );

    expect(result.serverExternalPackages).toEqual([
      "sharp",
      "ioredis",
      "bullmq",
    ]);
  });

  it("puts the GatoJS header entry before the headers a hook adds", async () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      (config) => ({
        ...config,
        headers: async () => [
          { source: "/api/(.*)", headers: [{ key: "X-Api", value: "1" }] },
        ],
      }),
      "phase-development-server",
    );

    expect(await result.headers?.()).toEqual([
      GATO_HEADER_ENTRY,
      API_HEADER_ENTRY,
    ]);
  });

  it("keeps the GatoJS header entry when the hook deletes headers", async () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      (config) => {
        const copy = { ...config };
        delete copy.headers;
        return copy;
      },
      "phase-development-server",
    );

    expect(await result.headers?.()).toEqual([GATO_HEADER_ENTRY]);
  });

  it("lists the GatoJS header entry once when the hook wraps the GatoJS headers", async () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      (config) => ({
        ...config,
        headers: async () => [
          ...((await config.headers?.()) ?? []),
          { source: "/api/(.*)", headers: [{ key: "X-Api", value: "1" }] },
        ],
      }),
      "phase-development-server",
    );

    expect(await result.headers?.()).toEqual([
      GATO_HEADER_ENTRY,
      API_HEADER_ENTRY,
    ]);
  });

  it("gives the same headers when applied twice to the same GatoJS config", async () => {
    const gato = gatoConfig();
    applyProjectNextConfig(gato, identity, "phase-development-server");
    const second = applyProjectNextConfig(
      gato,
      identity,
      "phase-development-server",
    );

    expect(await second.headers?.()).toEqual([GATO_HEADER_ENTRY]);
    expect(await gato.headers?.()).toEqual([GATO_HEADER_ENTRY]);
  });

  it("returns only the hook's header entry when the GatoJS config has no headers", async () => {
    const result = applyProjectNextConfig(
      { output: "standalone", serverExternalPackages: ["bullmq", "ioredis"] },
      (config) => ({
        ...config,
        headers: async () => [
          { source: "/api/(.*)", headers: [{ key: "X-Api", value: "1" }] },
        ],
      }),
      "phase-development-server",
    );

    expect(await result.headers?.()).toEqual([API_HEADER_ENTRY]);
  });

  it("accepts a GatoJS config without server externals and an identity hook", () => {
    const result = applyProjectNextConfig(
      { output: "standalone" },
      identity,
      "phase-development-server",
    );

    expect(result.output).toBe("standalone");
    expect(result.serverExternalPackages).toBeUndefined();
  });

  it("lets an error thrown by the hook propagate", () => {
    expect(() =>
      applyProjectNextConfig(
        gatoConfig(),
        () => {
          throw new Error("hook failed");
        },
        "phase-development-server",
      ),
    ).toThrow("hook failed");
  });
});

describe("applyProjectNextConfig logging", () => {
  const GATO_PATTERN = /\/api\/storage\/links\//;
  const PROJECT_PATTERN = /\/api\/health/;

  function loggingAfter(hook: ProjectNextConfig): NextConfig["logging"] {
    return applyProjectNextConfig(
      {
        ...gatoConfig(),
        logging: { incomingRequests: { ignore: [GATO_PATTERN] } },
      },
      hook,
      "phase-development-server",
    ).logging;
  }

  const logging =
    (own: NextConfig["logging"]): ProjectNextConfig =>
    (config) => ({ ...config, logging: own });

  it.each<[string, ProjectNextConfig, NextConfig["logging"]]>([
    [
      "an identity hook",
      identity,
      { incomingRequests: { ignore: [GATO_PATTERN] } },
    ],
    [
      "a hook that removes logging",
      logging(undefined),
      { incomingRequests: { ignore: [GATO_PATTERN] } },
    ],
    [
      "a hook that sets another option of logging",
      logging({ fetches: { fullUrl: true } }),
      {
        fetches: { fullUrl: true },
        incomingRequests: { ignore: [GATO_PATTERN] },
      },
    ],
    [
      "a hook that turns the log of requests on",
      logging({ incomingRequests: true }),
      { incomingRequests: { ignore: [GATO_PATTERN] } },
    ],
    [
      "a hook with an empty incomingRequests",
      logging({ incomingRequests: {} }),
      { incomingRequests: { ignore: [GATO_PATTERN] } },
    ],
  ])("ignores the links of the storage after %s", (_, hook, expected) => {
    expect(loggingAfter(hook)).toEqual(expected);
  });

  it("ignores the links of the storage and the requests of the project", () => {
    const result = loggingAfter(
      logging({
        serverFunctions: false,
        incomingRequests: { ignore: [PROJECT_PATTERN] },
      }),
    );

    expect(result).toEqual({
      serverFunctions: false,
      incomingRequests: {
        ignore: expect.arrayContaining([GATO_PATTERN, PROJECT_PATTERN]),
      },
    });
  });

  it("lists the pattern of GatoJS once when the hook adds its own to it", () => {
    const result = loggingAfter((config) => {
      const own = config.logging as {
        incomingRequests: { ignore: RegExp[] };
      };
      return {
        ...config,
        logging: {
          incomingRequests: {
            ignore: [...own.incomingRequests.ignore, PROJECT_PATTERN],
          },
        },
      };
    });

    expect(result).toEqual({
      incomingRequests: { ignore: [GATO_PATTERN, PROJECT_PATTERN] },
    });
  });

  it("keeps logging: false", () => {
    expect(loggingAfter(logging(false))).toBe(false);
  });

  it("keeps incomingRequests: false with the other options", () => {
    expect(
      loggingAfter(
        logging({ incomingRequests: false, fetches: { fullUrl: true } }),
      ),
    ).toEqual({ incomingRequests: false, fetches: { fullUrl: true } });
  });

  it.each<[string, NextConfig["logging"]]>([
    ["no logging", undefined],
    ["the log of requests turned on", { incomingRequests: true }],
    ["another option of logging", { fetches: { fullUrl: true } }],
  ])("leaves %s as it is when the GatoJS config has none", (_, own) => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      logging(own),
      "phase-development-server",
    );

    expect(result.logging).toEqual(own);
  });

  it("keeps the logging of the project when the GatoJS config has none", () => {
    const result = applyProjectNextConfig(
      gatoConfig(),
      logging({ incomingRequests: { ignore: [PROJECT_PATTERN] } }),
      "phase-development-server",
    );

    expect(result.logging).toEqual({
      incomingRequests: { ignore: [PROJECT_PATTERN] },
    });
  });
});

const headerEntry = (prefix: string) =>
  fc.record({
    source: fc
      .stringMatching(/^[a-z0-9]{1,8}$/)
      .map((tail) => `/${prefix}/${tail}`),
    headers: fc.array(
      fc.record({
        key: fc.stringMatching(/^X-[A-Za-z]{1,8}$/),
        value: fc.stringMatching(/^[a-z0-9]{1,8}$/),
      }),
      { minLength: 1, maxLength: 3 },
    ),
  });

const uniqueEntries = (prefix: string) =>
  fc.uniqueArray(headerEntry(prefix), {
    maxLength: 4,
    selector: (entry) => entry.source,
  });

describe("applyProjectNextConfig header merge", () => {
  test.prop([uniqueEntries("gato"), uniqueEntries("project"), fc.boolean()])(
    "lists GatoJS entries first and once, then the hook's own entries in order",
    async (gatoEntries, projectEntries, hookWrapsGato) => {
      const gato: NextConfig = {
        output: "standalone",
        serverExternalPackages: ["bullmq", "ioredis"],
        headers: async () => gatoEntries,
      };

      const result = applyProjectNextConfig(
        gato,
        (config) => ({
          ...config,
          headers: async () =>
            hookWrapsGato
              ? [...((await config.headers?.()) ?? []), ...projectEntries]
              : projectEntries,
        }),
        "phase-development-server",
      );

      expect(await result.headers?.()).toEqual([
        ...gatoEntries,
        ...projectEntries,
      ]);
    },
  );
});
