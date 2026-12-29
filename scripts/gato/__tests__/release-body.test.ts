// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { ReleaseInput } from "../release-body";
import {
  GENERATED_MARKER,
  RELEASE_NOTES_URL,
  moduleVersionLines,
  packageVersionLines,
  pullNumbersFromSubjects,
  releaseNotesUrl,
  renderReleaseBody,
} from "../release-body";

const SEM =
  "## [0.159.3](https://github.com/webamigos/gatojs/compare/v0.159.2...v0.159.3) (2026-12-29)\n" +
  "\n" +
  "### Bug Fixes\n" +
  "\n" +
  "* end connected apps when sessions end ([#722](https://github.com/webamigos/gatojs/issues/722)) ([9c22d72](https://github.com/webamigos/gatojs/commit/9c22d724194ad03d838534a96d2a29cdbb36babe))";

const SEED_HEADER =
  "## [0.160.0](https://github.com/webamigos/gatojs/compare/v0.159.3...v0.160.0) (2026-12-29)\n" +
  "\n" +
  "### Features\n" +
  "\n";

const SEED_LINE =
  "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11))";

const FALSE_CLOSES =
  ", closes [#719](https://github.com/webamigos/gatojs/issues/719)";

const NOTES_ONLY =
  "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n";

const MODULES_BEFORE = {
  core: { version: "0.110.0" },
  mcp: { version: "0.2.0", requiresCore: ">=0.110.0" },
  jobs: { version: "0.5.0" },
};

const MODULES_AFTER = {
  core: { version: "0.110.1" },
  mcp: { version: "0.2.1", requiresCore: ">=0.110.1" },
  jobs: { version: "0.5.0" },
};

const PACKAGES_BEFORE = { "gato-cli": "0.50.0", "create-gato-app": "0.6.31" };
const PACKAGES_AFTER = { "gato-cli": "0.51.0", "create-gato-app": "0.6.31" };

const BEHAVIOR_1_BODY =
  SEM +
  "\n\n<!-- gato:release-body -->\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), gato-cli 0.51.0\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n";

function input(overrides: Partial<ReleaseInput> = {}): ReleaseInput {
  return {
    repository: "webamigos/gatojs",
    version: "0.159.3",
    currentBody: SEM + "\n",
    pulls: [{ number: 722, closingIssues: [] }],
    modulesBefore: MODULES_BEFORE,
    modulesAfter: MODULES_AFTER,
    packagesBefore: PACKAGES_BEFORE,
    packagesAfter: PACKAGES_AFTER,
    ...overrides,
  };
}

function unchangedInput(overrides: Partial<ReleaseInput> = {}): ReleaseInput {
  return input({
    modulesBefore: MODULES_AFTER,
    packagesBefore: PACKAGES_AFTER,
    ...overrides,
  });
}

function markerLines(body: string): number {
  return body
    .split("\n")
    .filter((line) => line === "<!-- gato:release-body -->").length;
}

describe("constants", () => {
  it("names the marker line and the release notes page", () => {
    expect(GENERATED_MARKER).toBe("<!-- gato:release-body -->");
    expect(RELEASE_NOTES_URL).toBe("https://docs.gatojs.com/release-notes");
  });
});

describe("renderReleaseBody", () => {
  it("appends the changed modules and packages and the release notes link", () => {
    expect(renderReleaseBody(input())).toBe(BEHAVIOR_1_BODY);
  });

  it("gives the same body when run on its own output", () => {
    const first = renderReleaseBody(input());

    expect(renderReleaseBody(input({ currentBody: first }))).toBe(
      BEHAVIOR_1_BODY,
    );
  });

  it("removes a false closes reference of a pull request that closes nothing", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody: SEED_HEADER + SEED_LINE + FALSE_CLOSES + "\n",
        pulls: [{ number: 721, closingIssues: [] }],
      }),
    );

    expect(body).toBe(SEED_HEADER + SEED_LINE + NOTES_ONLY);
    expect(body).not.toContain("closes");
  });

  it("removes a markdown closes list with several references whole", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody:
          SEED_HEADER +
          SEED_LINE +
          ", closes [#1](https://github.com/webamigos/gatojs/issues/1) [#2](https://github.com/webamigos/gatojs/issues/2)\n",
        pulls: [],
      }),
    );

    expect(body).toBe(SEED_HEADER + SEED_LINE + NOTES_ONLY);
  });

  it("removes a plain closes list with several references whole", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody: SEED_HEADER + SEED_LINE + ", closes #3 #4\n",
        pulls: [],
      }),
    );

    expect(body).toBe(SEED_HEADER + SEED_LINE + NOTES_ONLY);
  });

  it("removes the closes of every line, not only the first one", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody:
          "### Features\n\n* one ([#5](https://github.com/webamigos/gatojs/issues/5)), closes #6\n* two ([#7](https://github.com/webamigos/gatojs/issues/7)), closes [#8](https://github.com/webamigos/gatojs/issues/8)\n",
        pulls: [],
      }),
    );

    expect(body).toBe(
      "### Features\n\n* one ([#5](https://github.com/webamigos/gatojs/issues/5))\n* two ([#7](https://github.com/webamigos/gatojs/issues/7))" +
        NOTES_ONLY,
    );
  });

  it("adds back the issue the pull request really closes", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody: SEED_HEADER + SEED_LINE + FALSE_CLOSES + "\n",
        pulls: [{ number: 721, closingIssues: [700] }],
      }),
    );

    expect(body).toBe(
      SEED_HEADER +
        "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#700](https://github.com/webamigos/gatojs/issues/700)" +
        NOTES_ONLY,
    );
  });

  it("adds back every issue the pull request really closes", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody: SEED_HEADER + SEED_LINE + FALSE_CLOSES + "\n",
        pulls: [{ number: 721, closingIssues: [700, 701] }],
      }),
    );

    expect(body).toBe(
      SEED_HEADER +
        "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#700](https://github.com/webamigos/gatojs/issues/700) [#701](https://github.com/webamigos/gatojs/issues/701)" +
        NOTES_ONLY,
    );
  });

  it("adds closes only to the line that links the pull request", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody:
          "### Features\n\n* a ([#7210](https://github.com/webamigos/gatojs/issues/7210))\n* b ([#721](https://github.com/webamigos/gatojs/issues/721))\n* c ([#722](https://github.com/webamigos/gatojs/issues/722)), closes #719\n",
        pulls: [
          { number: 721, closingIssues: [700] },
          { number: 722, closingIssues: [] },
          { number: 730, closingIssues: [800] },
        ],
      }),
    );

    expect(body).toBe(
      "### Features\n\n* a ([#7210](https://github.com/webamigos/gatojs/issues/7210))\n* b ([#721](https://github.com/webamigos/gatojs/issues/721)), closes [#700](https://github.com/webamigos/gatojs/issues/700)\n* c ([#722](https://github.com/webamigos/gatojs/issues/722))" +
        NOTES_ONLY,
    );
  });

  it("keeps only the release notes link when nothing changed", () => {
    expect(renderReleaseBody(unchangedInput({ pulls: [] }))).toBe(
      SEM +
        "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n",
    );
  });

  it("replaces an old generated part and keeps one marker line", () => {
    const body = renderReleaseBody(
      input({
        currentBody:
          SEM + "\n\n<!-- gato:release-body -->\n\nModules: core 0.1.0\n",
      }),
    );

    expect(body).toBe(BEHAVIOR_1_BODY);
    expect(markerLines(body)).toBe(1);
  });

  it("puts changed packages after the modules on the same line", () => {
    const body = renderReleaseBody(
      input({
        packagesAfter: { "gato-cli": "0.51.0", "create-gato-app": "0.6.32" },
      }),
    );

    expect(body).toContain(
      "\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), create-gato-app 0.6.32, gato-cli 0.51.0\n\n",
    );
  });

  it("ignores trailing blank lines of the current body", () => {
    expect(renderReleaseBody(input({ currentBody: SEM + "\n\n\n" }))).toBe(
      BEHAVIOR_1_BODY,
    );
  });

  it("gives the same output for a current body without a trailing line break", () => {
    expect(renderReleaseBody(input({ currentBody: SEM }))).toBe(
      BEHAVIOR_1_BODY,
    );
  });

  it("starts with the marker line when the current body is empty", () => {
    expect(renderReleaseBody(input({ currentBody: "" }))).toBe(
      "<!-- gato:release-body -->\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), gato-cli 0.51.0\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n",
    );
  });

  it("lists closed issues in ascending order", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody: SEED_HEADER + SEED_LINE + "\n",
        pulls: [{ number: 721, closingIssues: [10, 9] }],
      }),
    );

    expect(body).toBe(
      SEED_HEADER +
        "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#9](https://github.com/webamigos/gatojs/issues/9) [#10](https://github.com/webamigos/gatojs/issues/10)" +
        NOTES_ONLY,
    );
  });
});

describe("releaseNotesUrl", () => {
  it("links the anchor of version 0.159.0", () => {
    expect(releaseNotesUrl("0.159.0")).toBe(
      "https://docs.gatojs.com/release-notes#gatojs-0-159-0",
    );
  });

  it("links the anchor of version 1.0.0", () => {
    expect(releaseNotesUrl("1.0.0")).toBe(
      "https://docs.gatojs.com/release-notes#gatojs-1-0-0",
    );
  });

  it("links the anchor of a version with a two-digit patch", () => {
    expect(releaseNotesUrl("0.132.10")).toBe(
      "https://docs.gatojs.com/release-notes#gatojs-0-132-10",
    );
  });

  test.prop([fc.nat(), fc.nat(), fc.nat()])(
    "links the anchor built from the three version numbers",
    (major, minor, patch) => {
      expect(releaseNotesUrl(major + "." + minor + "." + patch)).toBe(
        "https://docs.gatojs.com/release-notes#gatojs-" +
          major +
          "-" +
          minor +
          "-" +
          patch,
      );
    },
  );

  it.each([
    "v0.159.0",
    "0.159",
    "0.159.0.1",
    "",
    "0.159.0-rc.1",
    " 0.159.0",
    "0.159.0 ",
    "0.159.x",
  ])("rejects the version %j and names it in the error", (version) => {
    let thrown: unknown;
    try {
      releaseNotesUrl(version);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain(version);
  });
});

describe("renderReleaseBody release notes link", () => {
  it("links the entry of the released version", () => {
    expect(renderReleaseBody(input({ version: "0.159.3" }))).toBe(
      SEM +
        "\n\n<!-- gato:release-body -->\n\nModules: core 0.110.1, mcp 0.2.1 (requires core ≥ 0.110.1), gato-cli 0.51.0\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n",
    );
  });

  it("links the entry of another version", () => {
    expect(renderReleaseBody(unchangedInput({ version: "0.160.0" }))).toBe(
      SEM +
        "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-160-0\n",
    );
  });

  it("replaces the bare link of an old body with the version link", () => {
    const body = renderReleaseBody(
      unchangedInput({
        currentBody:
          SEM +
          "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes\n",
      }),
    );

    expect(body).toBe(
      SEM +
        "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n",
    );
    expect(markerLines(body)).toBe(1);
    expect(
      body.split("\n").filter((line) => line.startsWith("Release notes:")),
    ).toHaveLength(1);
  });

  it("gives the same body when run again on a refreshed old body", () => {
    const first = renderReleaseBody(
      unchangedInput({
        currentBody:
          SEM +
          "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes\n",
      }),
    );

    expect(renderReleaseBody(unchangedInput({ currentBody: first }))).toBe(
      SEM +
        "\n\n<!-- gato:release-body -->\n\nRelease notes: https://docs.gatojs.com/release-notes#gatojs-0-159-3\n",
    );
  });

  it("rejects a version with the tag prefix", () => {
    expect(() => renderReleaseBody(input({ version: "v0.159.3" }))).toThrow(
      Error,
    );
  });
});

describe("moduleVersionLines", () => {
  it("lists changed modules with the core range", () => {
    expect(moduleVersionLines(MODULES_BEFORE, MODULES_AFTER)).toEqual([
      "core 0.110.1",
      "mcp 0.2.1 (requires core ≥ 0.110.1)",
    ]);
  });

  it("lists a new module", () => {
    expect(moduleVersionLines({}, { legal: { version: "0.1.0" } })).toEqual([
      "legal 0.1.0",
    ]);
  });

  it("leaves out a removed module", () => {
    expect(moduleVersionLines({ legal: { version: "0.1.0" } }, {})).toEqual([]);
  });

  it("shows a caret range as written", () => {
    expect(
      moduleVersionLines(
        { mcp: { version: "0.2.0" } },
        { mcp: { version: "0.2.1", requiresCore: "^0.110.0" } },
      ),
    ).toEqual(["mcp 0.2.1 (requires core ^0.110.0)"]);
  });

  it("turns a spaced lower bound into the sign", () => {
    expect(
      moduleVersionLines(
        { mcp: { version: "0.2.0" } },
        { mcp: { version: "0.2.1", requiresCore: ">= 0.110.0" } },
      ),
    ).toEqual(["mcp 0.2.1 (requires core ≥ 0.110.0)"]);
  });

  it("puts core first and the rest by name", () => {
    expect(
      moduleVersionLines(
        {
          mcp: { version: "0.2.0" },
          "api-keys": { version: "0.3.0" },
          core: { version: "0.110.0" },
        },
        {
          mcp: { version: "0.2.1" },
          "api-keys": { version: "0.3.1" },
          core: { version: "0.110.1" },
        },
      ),
    ).toEqual(["core 0.110.1", "api-keys 0.3.1", "mcp 0.2.1"]);
  });

  it("returns nothing when no version changed", () => {
    expect(moduleVersionLines(MODULES_AFTER, MODULES_AFTER)).toEqual([]);
  });

  it("keeps core first when core is given first next to a name that sorts before it", () => {
    expect(
      moduleVersionLines(
        {},
        { core: { version: "0.110.1" }, "api-keys": { version: "0.3.1" } },
      ),
    ).toEqual(["core 0.110.1", "api-keys 0.3.1"]);
  });
});

describe("packageVersionLines", () => {
  it("lists only the changed package", () => {
    expect(packageVersionLines(PACKAGES_BEFORE, PACKAGES_AFTER)).toEqual([
      "gato-cli 0.51.0",
    ]);
  });

  it("lists changed packages by name", () => {
    expect(
      packageVersionLines(PACKAGES_BEFORE, {
        "gato-cli": "0.51.0",
        "create-gato-app": "0.6.32",
      }),
    ).toEqual(["create-gato-app 0.6.32", "gato-cli 0.51.0"]);
  });

  it("returns nothing when no version changed", () => {
    expect(packageVersionLines(PACKAGES_BEFORE, PACKAGES_BEFORE)).toEqual([]);
  });

  it("lists new packages given in name order", () => {
    expect(
      packageVersionLines(
        {},
        { "create-gato-app": "0.6.32", "gato-cli": "0.51.0" },
      ),
    ).toEqual(["create-gato-app 0.6.32", "gato-cli 0.51.0"]);
  });
});

describe("pullNumbersFromSubjects", () => {
  it("returns unique numbers of trailing references in ascending order", () => {
    expect(
      pullNumbersFromSubjects([
        "chore(release): 0.160.0 [skip ci]",
        "feat(workflows): x (#721)",
        "fix: y (#719)",
        "docs: no pr",
        "fix: z (#719)",
        "fix: (#5) not at the end",
      ]),
    ).toEqual([719, 721]);
  });

  it("takes a reference followed only by spaces and not one followed by text", () => {
    expect(
      pullNumbersFromSubjects(["fix: w (#9)abc", "feat: x (#721) "]),
    ).toEqual([721]);
  });
});

const currentBodyArbitrary = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        SEM,
        SEED_LINE,
        "* c ([#722](https://github.com/webamigos/gatojs/issues/722))",
        FALSE_CLOSES,
        ", closes [#1](https://github.com/webamigos/gatojs/issues/1) [#2](https://github.com/webamigos/gatojs/issues/2)",
        ", closes #3 #4",
        "\n<!-- gato:release-body -->\n",
        "<!-- gato:release-body -->",
        "Modules: core 0.1.0",
        "\n",
        "\n\n",
        " ",
      ),
      fc.string({ maxLength: 12 }),
    ),
    { maxLength: 25 },
  )
  .map((parts) => parts.join(""));

const closingIssuesArbitrary = fc.uniqueArray(
  fc.integer({ min: 1, max: 999 }),
  { maxLength: 3 },
);

describe("renderReleaseBody invariants", () => {
  test.prop([
    currentBodyArbitrary,
    closingIssuesArbitrary,
    closingIssuesArbitrary,
  ])(
    "gives the same body when run on its own output",
    (currentBody, closingOf721, closingOf722) => {
      const pulls = [
        { number: 721, closingIssues: closingOf721 },
        { number: 722, closingIssues: closingOf722 },
      ];
      const first = renderReleaseBody(input({ currentBody, pulls }));

      expect(renderReleaseBody(input({ currentBody: first, pulls }))).toBe(
        first,
      );
    },
  );

  test.prop([currentBodyArbitrary, closingIssuesArbitrary])(
    "has exactly one marker line and ends with a single line break",
    (currentBody, closingIssues) => {
      const body = renderReleaseBody(
        input({ currentBody, pulls: [{ number: 721, closingIssues }] }),
      );

      expect(markerLines(body)).toBe(1);
      expect(body.endsWith("\n")).toBe(true);
      expect(body.endsWith("\n\n")).toBe(false);
    },
  );
});
