import { describe, expect, it } from "vitest";
import { resolveStateFiles } from "../resolve-state.js";

const dir = "/work/acme-shop";

const legacyContent = `${JSON.stringify(
  {
    kitVersion: "0.59.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 12,
    project: { name: "Acme Shop", slug: "acme-shop" },
    locales: ["pl", "en"],
    modules: {},
    projectModules: {},
    ejected: {},
  },
  null,
  2,
)}\n`;

const sameCurrentContent = `${JSON.stringify(
  {
    gatoVersion: "0.59.0",
    gatoRepo: "https://github.com/webamigos/gatojs.git",
    gatoFormat: 12,
    project: { name: "Acme Shop", slug: "acme-shop" },
    locales: ["pl", "en"],
    modules: {},
    projectModules: {},
    ejected: {},
  },
  null,
  2,
)}\n`;

const differentCurrentContent = `${JSON.stringify(
  {
    gatoVersion: "0.60.0",
    gatoRepo: "https://github.com/webamigos/gatojs.git",
    gatoFormat: 13,
    project: { name: "Acme Shop", slug: "acme-shop" },
    locales: ["pl", "en"],
    modules: {},
    projectModules: {},
    ejected: {},
  },
  null,
  2,
)}\n`;

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

const absent = { present: false, tracked: false, content: null };

describe("resolveStateFiles (8.4)", () => {
  it.each([[true], [false]])(
    "only .wa/kit.json (tracked: %s) migrates",
    (tracked) => {
      expect(
        resolveStateFiles({
          dir,
          legacy: { present: true, tracked, content: legacyContent },
          current: absent,
        }),
      ).toBe("migrate");
    },
  );

  it.each([[true], [false]])(
    "only .gato/state.json (tracked: %s) uses the current file",
    (tracked) => {
      expect(
        resolveStateFiles({
          dir,
          legacy: absent,
          current: { present: true, tracked, content: differentCurrentContent },
        }),
      ).toBe("use-current");
    },
  );

  it("both tracked with the same content after key mapping drops the legacy file", () => {
    expect(
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: legacyContent },
        current: { present: true, tracked: true, content: sameCurrentContent },
      }),
    ).toBe("drop-legacy");
  });

  it("the same content in another formatting still counts as the same", () => {
    expect(
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: legacyContent },
        current: {
          present: true,
          tracked: true,
          content: JSON.stringify(JSON.parse(sameCurrentContent)),
        },
      }),
    ).toBe("drop-legacy");
  });

  it("a tracked legacy file and an untracked equal current file drops the legacy file", () => {
    expect(
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: legacyContent },
        current: { present: true, tracked: false, content: sameCurrentContent },
      }),
    ).toBe("drop-legacy");
  });

  it("a tracked legacy file wins over a different untracked current file, which is backed up", () => {
    expect(
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: legacyContent },
        current: {
          present: true,
          tracked: false,
          content: differentCurrentContent,
        },
      }),
    ).toBe("backup-current-then-migrate");
  });

  it("a tracked current file wins over a different untracked legacy file", () => {
    expect(
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: false, content: legacyContent },
        current: {
          present: true,
          tracked: true,
          content: differentCurrentContent,
        },
      }),
    ).toBe("drop-legacy");
  });

  it("both tracked and different stops", () => {
    expect(() =>
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: legacyContent },
        current: {
          present: true,
          tracked: true,
          content: differentCurrentContent,
        },
      }),
    ).toThrow(
      new Error(
        "Both .wa/kit.json and .gato/state.json exist and differ; keep the right one, commit, and run update again",
      ),
    );
  });

  it("a fork repository that differs from the current one is a difference", () => {
    expect(() =>
      resolveStateFiles({
        dir,
        legacy: {
          present: true,
          tracked: true,
          content: legacyContent.replace(
            "https://github.com/webamigos/wa-kit.git",
            "https://example.com/fork.git",
          ),
        },
        current: { present: true, tracked: true, content: sameCurrentContent },
      }),
    ).toThrow(
      new Error(
        "Both .wa/kit.json and .gato/state.json exist and differ; keep the right one, commit, and run update again",
      ),
    );
  });

  it("neither file is not a GatoJS project", () => {
    expect(() =>
      resolveStateFiles({ dir, legacy: absent, current: absent }),
    ).toThrow(
      new Error(
        "No .gato/state.json in /work/acme-shop; this is not a GatoJS project",
      ),
    );
  });
  it("both untracked and different stops", () => {
    expect(() =>
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: false, content: legacyContent },
        current: {
          present: true,
          tracked: false,
          content: differentCurrentContent,
        },
      }),
    ).toThrow(
      new Error(
        "Both .wa/kit.json and .gato/state.json exist and differ; keep the right one, commit, and run update again",
      ),
    );
  });

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])(
    "a malformed .gato/state.json next to .wa/kit.json (tracked %s/%s) names the file",
    (legacyTracked, currentTracked) => {
      const error = thrownBy(() =>
        resolveStateFiles({
          dir,
          legacy: {
            present: true,
            tracked: legacyTracked,
            content: legacyContent,
          },
          current: {
            present: true,
            tracked: currentTracked,
            content: "{ gatoVersion: ",
          },
        }),
      );
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/^\.gato\/state\.json:/);
    },
  );

  it("a present .gato/state.json without its content is refused", () => {
    expect(() =>
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: legacyContent },
        current: { present: true, tracked: false, content: null },
      }),
    ).toThrow(
      new Error(".gato/state.json is present but its content was not read"),
    );
  });

  it("a present .wa/kit.json without its content is refused", () => {
    expect(() =>
      resolveStateFiles({
        dir,
        legacy: { present: true, tracked: true, content: null },
        current: { present: true, tracked: false, content: sameCurrentContent },
      }),
    ).toThrow(
      new Error(".wa/kit.json is present but its content was not read"),
    );
  });
});
