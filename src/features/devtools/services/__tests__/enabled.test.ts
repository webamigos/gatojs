// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { isDevtoolsEnabled } from "../enabled";

interface Environment {
  nodeEnv: string;
  targetEnv: string | undefined;
  devtools: string | undefined;
}

function enabledWith({ nodeEnv, targetEnv, devtools }: Environment): boolean {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("TARGET_ENV", targetEnv);
  vi.stubEnv("GATO_DEVTOOLS", devtools);
  return isDevtoolsEnabled();
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isDevtoolsEnabled in a development server", () => {
  it("is on for TARGET_ENV=local with GATO_DEVTOOLS unset", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "local",
        devtools: undefined,
      }),
    ).toBe(true);
  });

  it("is on when TARGET_ENV is unset and derives local from NODE_ENV", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: undefined,
        devtools: undefined,
      }),
    ).toBe(true);
  });

  it("is on when GATO_DEVTOOLS is blank and TARGET_ENV is local", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "local",
        devtools: "  ",
      }),
    ).toBe(true);
  });

  it("is on for TARGET_ENV=local with GATO_DEVTOOLS=true", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "local",
        devtools: "true",
      }),
    ).toBe(true);
  });

  it("is off for TARGET_ENV=local with GATO_DEVTOOLS=false", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "local",
        devtools: "false",
      }),
    ).toBe(false);
  });

  it("is off for GATO_DEVTOOLS=FALSE in any letter case with padding", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "local",
        devtools: " FALSE ",
      }),
    ).toBe(false);
  });

  it("is on for GATO_DEVTOOLS=' TRUE ' on staging", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "staging",
        devtools: " TRUE ",
      }),
    ).toBe(true);
  });

  it("is off for TARGET_ENV=staging with GATO_DEVTOOLS unset", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "staging",
        devtools: undefined,
      }),
    ).toBe(false);
  });

  it("is on for TARGET_ENV=staging with GATO_DEVTOOLS=true", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "staging",
        devtools: "true",
      }),
    ).toBe(true);
  });

  it("is off for TARGET_ENV=staging with GATO_DEVTOOLS=false", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "staging",
        devtools: "false",
      }),
    ).toBe(false);
  });

  it.each(["e2e", "ci", "test"])(
    "is off for TARGET_ENV=%s with GATO_DEVTOOLS unset",
    (targetEnv) => {
      expect(
        enabledWith({ nodeEnv: "development", targetEnv, devtools: undefined }),
      ).toBe(false);
    },
  );

  it.each(["e2e", "ci", "test"])(
    "is on for TARGET_ENV=%s with GATO_DEVTOOLS=true",
    (targetEnv) => {
      expect(
        enabledWith({ nodeEnv: "development", targetEnv, devtools: "true" }),
      ).toBe(true);
    },
  );

  it.each([undefined, "true", "false"])(
    "is off for TARGET_ENV=production with GATO_DEVTOOLS=%s",
    (devtools) => {
      expect(
        enabledWith({
          nodeEnv: "development",
          targetEnv: "production",
          devtools,
        }),
      ).toBe(false);
    },
  );

  it.each(["local", "staging", "production"])(
    "is off for an invalid GATO_DEVTOOLS=yes on TARGET_ENV=%s",
    (targetEnv) => {
      expect(
        enabledWith({ nodeEnv: "development", targetEnv, devtools: "yes" }),
      ).toBe(false);
    },
  );

  it.each(["1", "on", "truee", "tru"])(
    "is off for an invalid GATO_DEVTOOLS=%s on TARGET_ENV=local",
    (devtools) => {
      expect(
        enabledWith({ nodeEnv: "development", targetEnv: "local", devtools }),
      ).toBe(false);
    },
  );
});

describe("isDevtoolsEnabled outside a development server", () => {
  it.each(["local", "staging", "e2e", "ci"])(
    "is off for NODE_ENV=production and TARGET_ENV=%s with GATO_DEVTOOLS=true",
    (targetEnv) => {
      expect(
        enabledWith({ nodeEnv: "production", targetEnv, devtools: "true" }),
      ).toBe(false);
    },
  );

  it("is off for NODE_ENV=production with TARGET_ENV unset and GATO_DEVTOOLS=true", () => {
    expect(
      enabledWith({
        nodeEnv: "production",
        targetEnv: undefined,
        devtools: "true",
      }),
    ).toBe(false);
  });

  it("is off for NODE_ENV=production, TARGET_ENV=local and GATO_DEVTOOLS unset", () => {
    expect(
      enabledWith({
        nodeEnv: "production",
        targetEnv: "local",
        devtools: undefined,
      }),
    ).toBe(false);
  });

  it("is off for NODE_ENV=test, TARGET_ENV=local and GATO_DEVTOOLS unset", () => {
    expect(
      enabledWith({
        nodeEnv: "test",
        targetEnv: "local",
        devtools: undefined,
      }),
    ).toBe(false);
  });

  it("is off for NODE_ENV=test, TARGET_ENV=local and GATO_DEVTOOLS=true", () => {
    expect(
      enabledWith({ nodeEnv: "test", targetEnv: "local", devtools: "true" }),
    ).toBe(false);
  });
});

describe("isDevtoolsEnabled with an invalid TARGET_ENV", () => {
  it.each(["bogus", "demo"])(
    "returns false without throwing for TARGET_ENV=%s with GATO_DEVTOOLS=true",
    (targetEnv) => {
      expect(
        enabledWith({ nodeEnv: "development", targetEnv, devtools: "true" }),
      ).toBe(false);
    },
  );

  it("returns false without throwing for TARGET_ENV=bogus with GATO_DEVTOOLS unset", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "bogus",
        devtools: undefined,
      }),
    ).toBe(false);
  });

  it("returns false without throwing for TARGET_ENV=bogus with GATO_DEVTOOLS=false", () => {
    expect(
      enabledWith({
        nodeEnv: "development",
        targetEnv: "bogus",
        devtools: "false",
      }),
    ).toBe(false);
  });
});
