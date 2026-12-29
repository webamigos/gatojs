// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { PullRequest, ReleaseInput } from "../release-body";
import {
  GENERATED_MARKER,
  checkAfterUpdate,
  findDocsAnchor,
  moduleVersionLines,
  packageVersionLines,
  pullDescription,
  pullNumbersFromSubjects,
  renderReleaseBody,
} from "../release-body";

const SEM =
  "## [0.159.3](https://github.com/webamigos/gatojs/compare/v0.159.2...v0.159.3) (2026-12-29)\n" +
  "\n" +
  "### Bug Fixes\n" +
  "\n" +
  "* end connected apps when sessions end ([#722](https://github.com/webamigos/gatojs/issues/722)) ([9c22d72](https://github.com/webamigos/gatojs/commit/9c22d724194ad03d838534a96d2a29cdbb36babe))";

const SEM_WITH_FALSE_CLOSES =
  "## [0.160.0](https://github.com/webamigos/gatojs/compare/v0.159.3...v0.160.0) (2026-12-29)\n" +
  "\n" +
  "### Features\n" +
  "\n" +
  "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#719](https://github.com/webamigos/gatojs/issues/719)\n";

const SEM_WITHOUT_CLOSES =
  "## [0.160.0](https://github.com/webamigos/gatojs/compare/v0.159.3...v0.160.0) (2026-12-29)\n" +
  "\n" +
  "### Features\n" +
  "\n" +
  "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11))";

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

const PACKAGES = { "gato-cli": "0.50.0", "create-gato-app": "0.6.31" };

function pull(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 722,
    title: "fix: end connected apps when sessions end",
    body: "## What\n\nTwo behaviour fixes.\n\n## Versions\n\n- core 0.110.1",
    closingIssues: [],
    ...overrides,
  };
}

function input(overrides: Partial<ReleaseInput> = {}): ReleaseInput {
  return {
    repository: "webamigos/gatojs",
    version: "0.159.3",
    currentBody: SEM + "\n",
    pulls: [pull()],
    modulesBefore: MODULES_BEFORE,
    modulesAfter: MODULES_AFTER,
    packagesBefore: PACKAGES,
    packagesAfter: PACKAGES,
    docsAnchor: "gatojs-0-159-3-ai-app-connections",
    deniedTerms: [],
    ...overrides,
  };
}

function seedPull(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 721,
    title: "feat(workflows): run a transition as a member from a seed script",
    body: "## What\n\nA seed script can run a transition.",
    closingIssues: [],
    ...overrides,
  };
}

function seedInput(overrides: Partial<ReleaseInput> = {}): ReleaseInput {
  return input({
    version: "0.160.0",
    currentBody: SEM_WITH_FALSE_CLOSES,
    pulls: [seedPull()],
    modulesBefore: MODULES_AFTER,
    modulesAfter: MODULES_AFTER,
    docsAnchor: null,
    ...overrides,
  });
}

const BEHAVIOR_1_BODY =
  SEM +
  "\n" +
  "\n" +
  "<!-- gato:release-body -->\n" +
  "\n" +
  "### End connected apps when sessions end (#722)\n" +
  "\n" +
  "Two behaviour fixes.\n" +
  "\n" +
  "### Module versions\n" +
  "\n" +
  "- core 0.110.1\n" +
  "- mcp 0.2.1 (requires core ≥ 0.110.1)\n" +
  "\n" +
  "### Links\n" +
  "\n" +
  "- Pull request: [#722](https://github.com/webamigos/gatojs/pull/722)\n" +
  "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes#gatojs-0-159-3-ai-app-connections)\n";

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe("GENERATED_MARKER", () => {
  it("is the html comment that starts the generated part", () => {
    expect(GENERATED_MARKER).toBe("<!-- gato:release-body -->");
  });
});

describe("renderReleaseBody", () => {
  it("renders the semantic-release section, the pull request, module versions and links", () => {
    const result = renderReleaseBody(input());

    expect(result.body).toBe(BEHAVIOR_1_BODY);
    expect(result.fellBackToTitle).toEqual([]);
  });

  it("gives the same body when run on its own output", () => {
    const first = renderReleaseBody(input());
    const second = renderReleaseBody(input({ currentBody: first.body }));

    expect(second.body).toBe(BEHAVIOR_1_BODY);
  });

  it("replaces an older generated part from the marker line on", () => {
    const result = renderReleaseBody(
      input({
        currentBody:
          SEM +
          "\n\n<!-- gato:release-body -->\n\n### Old heading (#1)\n\nOld text.\n",
      }),
    );

    expect(result.body).toBe(BEHAVIOR_1_BODY);
  });

  it("removes a false closes reference that the pull request does not close", () => {
    const result = renderReleaseBody(seedInput());

    expect(result.body).toBe(
      SEM_WITHOUT_CLOSES +
        "\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Run a transition as a member from a seed script (#721)\n" +
        "\n" +
        "A seed script can run a transition.\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Pull request: [#721](https://github.com/webamigos/gatojs/pull/721)\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
    expect(result.body).not.toContain("closes");
  });

  it("does not add closes from a closing keyword in the pull request text", () => {
    const result = renderReleaseBody(
      seedInput({
        pulls: [
          seedPull({
            body: "## Gates\n\nok\n\nCloses #719. Fixes #718. Resolves #717.",
          }),
        ],
      }),
    );

    expect(result.body.startsWith(SEM_WITHOUT_CLOSES + "\n\n")).toBe(true);
    expect(result.body).not.toContain(", closes");
  });

  it("removes every reference of a markdown closes list", () => {
    const result = renderReleaseBody(
      seedInput({
        pulls: [],
        currentBody:
          "### Features\n\n* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#1](https://github.com/webamigos/gatojs/issues/1) [#2](https://github.com/webamigos/gatojs/issues/2)\n",
      }),
    );

    expect(result.body).toBe(
      "### Features\n" +
        "\n" +
        "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11))\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
  });

  it("removes every reference of a plain closes list", () => {
    const result = renderReleaseBody(
      seedInput({
        pulls: [],
        currentBody:
          "### Features\n\n* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)), closes #3 #4\n",
      }),
    );

    expect(result.body).toBe(
      "### Features\n" +
        "\n" +
        "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721))\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
  });

  it("removes the closes of every line, not only the first one", () => {
    const result = renderReleaseBody(
      seedInput({
        pulls: [],
        currentBody:
          "### Features\n\n* one ([#5](https://github.com/webamigos/gatojs/issues/5)), closes #6\n* two ([#7](https://github.com/webamigos/gatojs/issues/7)), closes #8\n",
      }),
    );

    expect(result.body).toBe(
      "### Features\n" +
        "\n" +
        "* one ([#5](https://github.com/webamigos/gatojs/issues/5))\n" +
        "* two ([#7](https://github.com/webamigos/gatojs/issues/7))\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
  });

  it("adds back the issue the pull request really closes", () => {
    const result = renderReleaseBody(
      seedInput({ pulls: [seedPull({ closingIssues: [700] })] }),
    );

    expect(result.body).toBe(
      "## [0.160.0](https://github.com/webamigos/gatojs/compare/v0.159.3...v0.160.0) (2026-12-29)\n" +
        "\n" +
        "### Features\n" +
        "\n" +
        "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#700](https://github.com/webamigos/gatojs/issues/700)\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Run a transition as a member from a seed script (#721)\n" +
        "\n" +
        "A seed script can run a transition.\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Pull request: [#721](https://github.com/webamigos/gatojs/pull/721)\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
  });

  it("adds back every closed issue and ignores closing keywords in the pull request text", () => {
    const result = renderReleaseBody(
      seedInput({
        pulls: [
          seedPull({
            body: "## What\n\nA seed script can run a transition. Closes #719.",
            closingIssues: [700, 701],
          }),
        ],
      }),
    );

    expect(result.body).toContain(
      "* **workflows:** run a transition ([#721](https://github.com/webamigos/gatojs/issues/721)) ([0831b11](https://github.com/webamigos/gatojs/commit/0831b11)), closes [#700](https://github.com/webamigos/gatojs/issues/700) [#701](https://github.com/webamigos/gatojs/issues/701)\n",
    );
    expect(result.body).not.toContain("issues/719");
  });

  it("keeps the real closes stable over a second run", () => {
    const first = renderReleaseBody(
      seedInput({ pulls: [seedPull({ closingIssues: [700, 701] })] }),
    );
    const second = renderReleaseBody(
      seedInput({
        currentBody: first.body,
        pulls: [seedPull({ closingIssues: [700, 701] })],
      }),
    );

    expect(second.body).toBe(first.body);
    expect(countOccurrences(second.body, "closes")).toBe(1);
  });

  it("gives a pull request without a usable description only its heading", () => {
    const result = renderReleaseBody(
      seedInput({
        currentBody: SEM + "\n",
        pulls: [
          seedPull({
            number: 730,
            title: "chore: bump things",
            body: "## Gates\n\nok",
          }),
        ],
      }),
    );

    expect(result.body).toBe(
      SEM +
        "\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Bump things (#730)\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Pull request: [#730](https://github.com/webamigos/gatojs/pull/730)\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
  });

  it("puts the check section of one pull request after module versions and before links", () => {
    const result = renderReleaseBody(
      input({
        pulls: [
          pull({
            body: "## What\n\nTwo behaviour fixes.\n\n**After the update**\n\nRun `npx prisma migrate dev`.",
          }),
        ],
      }),
    );

    expect(result.body).toBe(
      SEM +
        "\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### End connected apps when sessions end (#722)\n" +
        "\n" +
        "Two behaviour fixes.\n" +
        "\n" +
        "### Module versions\n" +
        "\n" +
        "- core 0.110.1\n" +
        "- mcp 0.2.1 (requires core ≥ 0.110.1)\n" +
        "\n" +
        "### Check after the update\n" +
        "\n" +
        "Run `npx prisma migrate dev`.\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Pull request: [#722](https://github.com/webamigos/gatojs/pull/722)\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes#gatojs-0-159-3-ai-app-connections)\n",
    );
  });

  it("puts a sub-heading before each check text when two pull requests have one", () => {
    const result = renderReleaseBody(
      input({
        modulesBefore: MODULES_AFTER,
        docsAnchor: null,
        pulls: [
          seedPull({
            title: "feat(workflows): run a transition as a member",
            body: "## What\n\nMembers can run transitions.\n\n## After the update\n\nRun `npx prisma migrate dev`.",
          }),
          pull({
            body: "## What\n\nTwo behaviour fixes.\n\n**For existing projects**\n\nSign in again.",
          }),
        ],
      }),
    );

    expect(result.body).toBe(
      SEM +
        "\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### Run a transition as a member (#721)\n" +
        "\n" +
        "Members can run transitions.\n" +
        "\n" +
        "### End connected apps when sessions end (#722)\n" +
        "\n" +
        "Two behaviour fixes.\n" +
        "\n" +
        "### Check after the update\n" +
        "\n" +
        "#### Run a transition as a member (#721)\n" +
        "\n" +
        "Run `npx prisma migrate dev`.\n" +
        "\n" +
        "#### End connected apps when sessions end (#722)\n" +
        "\n" +
        "Sign in again.\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Pull request: [#721](https://github.com/webamigos/gatojs/pull/721)\n" +
        "- Pull request: [#722](https://github.com/webamigos/gatojs/pull/722)\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
  });

  it("puts no sub-heading when only one of two pull requests has a check text", () => {
    const result = renderReleaseBody(
      input({
        pulls: [
          seedPull({ body: "## What\n\nMembers can run transitions." }),
          pull({
            body: "## What\n\nTwo behaviour fixes.\n\n**After the update**\n\nSign in again.",
          }),
        ],
      }),
    );

    expect(result.body).toContain(
      "### Check after the update\n\nSign in again.\n\n### Links\n",
    );
    expect(result.body).not.toContain("####");
  });

  it("copies nothing but the heading of a pull request that mentions a security audit", () => {
    const result = renderReleaseBody(
      input({
        pulls: [
          pull({
            body: "## What\n\nFixes from the security audit.\n\n**After the update**\n\nSign in again.",
          }),
        ],
      }),
    );

    expect(result.body).toBe(
      SEM +
        "\n" +
        "\n" +
        "<!-- gato:release-body -->\n" +
        "\n" +
        "### End connected apps when sessions end (#722)\n" +
        "\n" +
        "### Module versions\n" +
        "\n" +
        "- core 0.110.1\n" +
        "- mcp 0.2.1 (requires core ≥ 0.110.1)\n" +
        "\n" +
        "### Links\n" +
        "\n" +
        "- Pull request: [#722](https://github.com/webamigos/gatojs/pull/722)\n" +
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes#gatojs-0-159-3-ai-app-connections)\n",
    );
    expect(result.fellBackToTitle).toEqual([722]);
  });

  it("checks the public text without regard to case", () => {
    const result = renderReleaseBody(
      input({
        pulls: [pull({ body: "## What\n\nFixes from the Security AUDIT." })],
      }),
    );

    expect(result.body).not.toContain("Fixes from");
    expect(result.fellBackToTitle).toEqual([722]);
  });

  it("copies nothing of a pull request that mentions an audit finding", () => {
    const result = renderReleaseBody(
      input({ pulls: [pull({ body: "## What\n\nAn Audit Finding." })] }),
    );

    expect(result.body).not.toContain("Finding");
    expect(result.fellBackToTitle).toEqual([722]);
  });

  it("copies nothing of a pull request whose check section mentions an audit finding", () => {
    const result = renderReleaseBody(
      input({
        pulls: [
          pull({
            body: "## What\n\nTwo behaviour fixes.\n\n**After the update**\n\nClose the audit finding by hand.",
          }),
        ],
      }),
    );

    expect(result.body).not.toContain("Two behaviour fixes.");
    expect(result.body).not.toContain("### Check after the update");
    expect(result.body).not.toContain("by hand");
    expect(result.fellBackToTitle).toEqual([722]);
  });

  it("copies nothing of a pull request that contains a denied term", () => {
    const result = renderReleaseBody(
      input({
        deniedTerms: ["acme"],
        pulls: [pull({ body: "## What\n\nBuilt for ACME Corp." })],
      }),
    );

    expect(result.body).not.toContain("ACME");
    expect(result.body).toContain(
      "### End connected apps when sessions end (#722)\n\n### Module versions\n",
    );
    expect(result.fellBackToTitle).toEqual([722]);
  });

  it("copies nothing of a pull request whose check section contains a denied term", () => {
    const result = renderReleaseBody(
      input({
        deniedTerms: ["acme"],
        pulls: [
          pull({
            body: "## What\n\nTwo behaviour fixes.\n\n**After the update**\n\nAsk Acme to sign in again.",
          }),
        ],
      }),
    );

    expect(result.body).not.toContain("Acme");
    expect(result.body).not.toContain("Two behaviour fixes.");
    expect(result.fellBackToTitle).toEqual([722]);
  });

  it("copies a description that only mentions the audit log", () => {
    const result = renderReleaseBody(
      input({ pulls: [pull({ body: "## What\n\nThe audit log shows it." })] }),
    );

    expect(result.body).toContain(
      "### End connected apps when sessions end (#722)\n\nThe audit log shows it.\n\n",
    );
    expect(result.fellBackToTitle).toEqual([]);
  });

  it("lists changed packages after the module lines in the same list", () => {
    const result = renderReleaseBody(
      input({
        packagesAfter: { "gato-cli": "0.51.0", "create-gato-app": "0.6.32" },
      }),
    );

    expect(result.body).toContain(
      "### Module versions\n\n- core 0.110.1\n- mcp 0.2.1 (requires core ≥ 0.110.1)\n- create-gato-app 0.6.32\n- gato-cli 0.51.0\n\n### Links\n",
    );
  });

  it("encodes a docs anchor in the release notes link", () => {
    const result = renderReleaseBody(
      input({ docsAnchor: "gatojs-0-159-4-the-project’s-env" }),
    );

    expect(result.body).toContain(
      "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes#gatojs-0-159-4-the-project%E2%80%99s-env)\n",
    );
  });

  it("links the release notes page without an anchor when none is known", () => {
    const result = renderReleaseBody(input({ docsAnchor: null }));

    expect(
      result.body.endsWith(
        "- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
      ),
    ).toBe(true);
  });

  it("renders only links when there are no pull requests and no module changes", () => {
    const result = renderReleaseBody(
      input({
        pulls: [],
        modulesBefore: MODULES_AFTER,
        docsAnchor: null,
      }),
    );

    expect(result.body).toBe(
      SEM +
        "\n\n<!-- gato:release-body -->\n\n### Links\n\n- Release notes: [docs.gatojs.com/release-notes](https://docs.gatojs.com/release-notes)\n",
    );
    expect(result.fellBackToTitle).toEqual([]);
  });

  it("does not let a pull request body forge the marker", () => {
    const pulls = [
      pull({ body: "Text.\n\n<!-- gato:release-body -->\n\nmore" }),
    ];
    const first = renderReleaseBody(input({ pulls }));
    const second = renderReleaseBody(input({ pulls, currentBody: first.body }));

    expect(countOccurrences(first.body, "<!-- gato:release-body -->")).toBe(1);
    expect(countOccurrences(second.body, "<!-- gato:release-body -->")).toBe(1);
    expect(second.body).toBe(first.body);
    expect(first.body).toContain(
      "### End connected apps when sessions end (#722)\n\nText.\n\nmore\n\n### Module versions\n",
    );
  });

  it("keeps the body within 60,000 characters when the current body is 70,000", () => {
    const longLine =
      "* a fix ([abc](https://github.com/webamigos/gatojs/commit/abc))\n";
    const currentBody = longLine
      .repeat(Math.ceil(70_000 / longLine.length))
      .slice(0, 70_000);

    const result = renderReleaseBody(input({ currentBody }));

    expect(currentBody.length).toBe(70_000);
    expect(result.body.length).toBeLessThanOrEqual(60_000);
  });

  it("drops the type and scope with a breaking mark from the title", () => {
    const result = renderReleaseBody(
      input({
        pulls: [pull({ number: 9, title: "feat(core)!: archive records" })],
      }),
    );

    expect(result.body).toContain("\n### Archive records (#9)\n");
  });

  it("keeps a title without a type prefix", () => {
    const result = renderReleaseBody(
      input({ pulls: [pull({ number: 9, title: "Archive records" })] }),
    );

    expect(result.body).toContain("\n### Archive records (#9)\n");
  });
});

describe("pullDescription", () => {
  it("takes the release note section before a summary and the preamble", () => {
    expect(
      pullDescription(
        "Intro.\n\n## Release note\n\nPeople can archive records.\n\n## What\n\nOther.",
      ),
    ).toBe("People can archive records.");
  });

  it("takes the release note section even when a summary section comes first", () => {
    expect(
      pullDescription(
        "## What\n\nOther.\n\n### Release notes\n\nPeople can archive records.",
      ),
    ).toBe("People can archive records.");
  });

  it("accepts a bold release note heading", () => {
    expect(
      pullDescription(
        "Intro.\n\n**Release note**\n\nPeople can archive records.\n\n**What**\n\nOther.",
      ),
    ).toBe("People can archive records.");
  });

  it("accepts a bold release note heading with a colon", () => {
    expect(
      pullDescription(
        "Intro.\n\n**Release note:**\n\nPeople can archive records.",
      ),
    ).toBe("People can archive records.");
  });

  it("takes the what and why section", () => {
    expect(
      pullDescription(
        "## Plan\n\nx\n\n## What and why\n\nRecords can be archived.\n\n## Gates\n\nok",
      ),
    ).toBe("Records can be archived.");
  });

  it("takes the summary section", () => {
    expect(
      pullDescription(
        "## Plan\n\nx\n\n## Summary\n\nRecords can be archived.\n\n## Gates\n\nok",
      ),
    ).toBe("Records can be archived.");
  });

  it("takes the what section", () => {
    expect(
      pullDescription(
        "## Plan\n\nx\n\n## What\n\nRecords can be archived.\n\n## Gates\n\nok",
      ),
    ).toBe("Records can be archived.");
  });

  it("takes the what changed section", () => {
    expect(
      pullDescription(
        "## Plan\n\nx\n\n## What changed\n\nRecords can be archived.\n\n## Gates\n\nok",
      ),
    ).toBe("Records can be archived.");
  });

  it("takes the summary section before the preamble", () => {
    expect(
      pullDescription("Intro.\n\n## What\n\nRecords can be archived."),
    ).toBe("Records can be archived.");
  });

  it("takes the preamble up to the first bold heading", () => {
    expect(
      pullDescription(
        "Records can now be archived.\n\nA second paragraph.\n\n**How it was verified**\n\n- tests",
      ),
    ).toBe("Records can now be archived.\n\nA second paragraph.");
  });

  it("returns null for an empty body", () => {
    expect(pullDescription("")).toBeNull();
  });

  it("returns null for a body with only other sections", () => {
    expect(pullDescription("## Gates\n\nok")).toBeNull();
  });

  it("returns null for a body with only a comment", () => {
    expect(pullDescription("<!-- only a comment -->")).toBeNull();
  });

  it("skips a table block", () => {
    expect(pullDescription("Intro.\n\n| a | b |\n| - | - |\n\nAfter.")).toBe(
      "Intro.\n\nAfter.",
    );
  });

  it("skips a fenced code block", () => {
    expect(
      pullDescription(
        "Intro.\n\n```sh\nnpm run verify\n\nnpm test\n```\n\nAfter.",
      ),
    ).toBe("Intro.\n\nAfter.");
  });

  it("removes an inline html comment", () => {
    expect(pullDescription("Visible <!-- hidden --> text.")).toBe(
      "Visible  text.",
    );
  });

  it("drops everything after an unclosed html comment", () => {
    expect(pullDescription("Shown.\n\n<!-- open\n\nnever shown")).toBe(
      "Shown.",
    );
  });

  it("keeps both paragraphs around a multi-line html comment", () => {
    expect(
      pullDescription("First.\n\n<!--\nhidden\n\nlines\n-->\n\nSecond."),
    ).toBe("First.\n\nSecond.");
  });

  it("drops the generated-with line", () => {
    expect(
      pullDescription(
        "Text.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)",
      ),
    ).toBe("Text.");
  });

  it("puts mentions in backticks and leaves emails and code alone", () => {
    expect(
      pullDescription(
        "Thanks @octocat and (@team-x), mail a@b.co, keep `@types/node`.",
      ),
    ).toBe(
      "Thanks `@octocat` and (`@team-x`), mail a@b.co, keep `@types/node`.",
    );
  });

  it("removes a forged marker from the description", () => {
    expect(pullDescription("Text.\n\n<!-- gato:release-body -->\n\nmore")).toBe(
      "Text.\n\nmore",
    );
  });

  it("cuts a long paragraph after a sentence that ends exactly at 600 characters", () => {
    const paragraph = "Aaaaa." + " Aaaaaaaaa.".repeat(63);

    const result = pullDescription(paragraph);

    expect(paragraph.length).toBe(699);
    expect(result?.length).toBe(600);
    expect(result?.endsWith("a.")).toBe(true);
    expect(paragraph.startsWith(result ?? "missing")).toBe(true);
  });

  it("cuts a long paragraph before a sentence that ends at 601 characters", () => {
    const paragraph = "Aaaaaa." + " Aaaaaaaaa.".repeat(63);

    const result = pullDescription(paragraph);

    expect(paragraph.length).toBe(700);
    expect(result?.length).toBe(590);
    expect(result?.endsWith("a.")).toBe(true);
    expect(paragraph.startsWith(result ?? "missing")).toBe(true);
  });

  it("cuts a long paragraph without a sentence end at the last space and adds an ellipsis", () => {
    const paragraph = "abcdef ".repeat(100).trim();

    const result = pullDescription(paragraph);

    expect(paragraph.length).toBe(699);
    expect(result?.length).toBe(595);
    expect(result?.endsWith("abcdef…")).toBe(true);
    expect(paragraph.startsWith(result?.slice(0, -1) ?? "missing")).toBe(true);
  });

  it("drops the blocks after the first block that does not fit", () => {
    const first = "B".repeat(299) + ".";
    const second = "C".repeat(249) + ".";
    const third = "D".repeat(99) + ".";

    expect(pullDescription(`${first}\n\n${second}\n\n${third}`)).toBe(
      `${first}\n\n${second}`,
    );
  });

  it("keeps two blocks that together are exactly 600 characters", () => {
    const first = "B".repeat(299) + ".";
    const second = "C".repeat(297) + ".";

    expect(pullDescription(`${first}\n\n${second}`)).toBe(
      `${first}\n\n${second}`,
    );
  });
});

describe("checkAfterUpdate", () => {
  it("takes the after-the-update section", () => {
    expect(
      checkAfterUpdate(
        "**After the update**\n\nRun `npx prisma migrate dev`.\n\n**How it was verified**\n\nx",
      ),
    ).toBe("Run `npx prisma migrate dev`.");
  });

  it("takes the check-after-the-update section", () => {
    expect(
      checkAfterUpdate(
        "## What\n\nx\n\n## Check after the update\n\nSign in again.\n\n## Gates\n\nok",
      ),
    ).toBe("Sign in again.");
  });

  it("takes the for-existing-projects section", () => {
    expect(
      checkAfterUpdate("Intro.\n\n**For existing projects**\n\nSign in again."),
    ).toBe("Sign in again.");
  });

  it("returns null without such a section", () => {
    expect(checkAfterUpdate("## What\n\nRecords can be archived.")).toBeNull();
  });

  it("cuts after a sentence that ends exactly at 1,500 characters", () => {
    const paragraph = "Aaa." + " Aaaaaaaaa.".repeat(140);

    const result = checkAfterUpdate(`## After the update\n\n${paragraph}`);

    expect(paragraph.length).toBe(1544);
    expect(result?.length).toBe(1500);
    expect(paragraph.startsWith(result ?? "missing")).toBe(true);
  });

  it("cuts before a sentence that ends at 1,501 characters", () => {
    const paragraph = "Aaaa." + " Aaaaaaaaa.".repeat(140);

    const result = checkAfterUpdate(`## After the update\n\n${paragraph}`);

    expect(paragraph.length).toBe(1545);
    expect(result?.length).toBe(1490);
    expect(paragraph.startsWith(result ?? "missing")).toBe(true);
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

  it("shows a range that is not a lower bound as written", () => {
    expect(
      moduleVersionLines(
        { mcp: { version: "0.2.0" } },
        { mcp: { version: "0.2.1", requiresCore: "^0.110.0" } },
      ),
    ).toEqual(["mcp 0.2.1 (requires core ^0.110.0)"]);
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
});

describe("packageVersionLines", () => {
  it("lists only the changed package", () => {
    expect(
      packageVersionLines(PACKAGES, {
        "gato-cli": "0.51.0",
        "create-gato-app": "0.6.31",
      }),
    ).toEqual(["gato-cli 0.51.0"]);
  });

  it("lists changed packages by name", () => {
    expect(
      packageVersionLines(PACKAGES, {
        "gato-cli": "0.51.0",
        "create-gato-app": "0.6.32",
      }),
    ).toEqual(["create-gato-app 0.6.32", "gato-cli 0.51.0"]);
  });

  it("returns nothing when no version changed", () => {
    expect(packageVersionLines(PACKAGES, PACKAGES)).toEqual([]);
  });
});

describe("findDocsAnchor", () => {
  const html =
    '<main><h2 id="gatojs-0-160-0-workflow-transitions">0.160.0</h2><p>x</p><h2 id="gatojs-0-159-3-ai-apps">0.159.3</h2></main>';

  it("finds the anchor of the version", () => {
    expect(findDocsAnchor(html, "0.159.3")).toBe("gatojs-0-159-3-ai-apps");
  });

  it("does not take a longer minor version for a shorter one", () => {
    expect(findDocsAnchor('<h2 id="gatojs-0-160-0-x">', "0.16.0")).toBeNull();
  });

  it("does not take a shorter minor version for a longer one", () => {
    expect(findDocsAnchor('<h2 id="gatojs-0-16-0-x">', "0.160.0")).toBeNull();
  });

  it("does not take a longer patch version for a shorter one", () => {
    expect(findDocsAnchor('<h2 id="gatojs-0-16-10-x">', "0.16.1")).toBeNull();
  });

  it("does not take an id that only contains the version anchor", () => {
    expect(
      findDocsAnchor('<h2 id="old-gatojs-0-160-0-x">', "0.160.0"),
    ).toBeNull();
  });

  it("returns null when the page has no anchor of the version", () => {
    expect(findDocsAnchor(html, "0.158.0")).toBeNull();
  });

  it("returns an anchor with a typographic apostrophe as written", () => {
    expect(
      findDocsAnchor('<h2 id="gatojs-0-159-4-the-project’s-env">', "0.159.4"),
    ).toBe("gatojs-0-159-4-the-project’s-env");
  });
});

describe("pullNumbersFromSubjects", () => {
  it("returns unique pull request numbers from trailing references in ascending order", () => {
    expect(
      pullNumbersFromSubjects([
        "chore(release): 0.160.0 [skip ci]",
        "feat(workflows): x (#721)",
        "fix: y (#719)",
        "docs: no pr",
        "fix: z (#719)",
      ]),
    ).toEqual([719, 721]);
  });

  it("ignores a reference that is not at the end of the subject", () => {
    expect(
      pullNumbersFromSubjects(["fix: after (#719) more", "fix: see #5"]),
    ).toEqual([]);
  });
});

const fragments = [
  "<!--",
  "-->",
  ", closes [#1](u)",
  ", closes #3 #4",
  "@name",
  "**heading**",
  "**After the update**",
  "## What",
  "## Release note",
  "<!-- gato:release-body -->",
  "```",
  "| a | b |",
  "🤖 Generated with",
  "security audit",
  "Text. ",
  "word ",
  "\n",
  "\n\n",
];

const textArbitrary = fc
  .array(
    fc.oneof(fc.constantFrom(...fragments), fc.string({ maxLength: 20 })),
    {
      maxLength: 30,
    },
  )
  .map((parts) => parts.join(""));

const titleArbitrary = fc
  .tuple(
    fc.constantFrom("", "feat: ", "fix(core)!: ", "chore(release): "),
    textArbitrary,
  )
  .map(([prefix, text]) => (prefix + text).replace(/[\r\n]/g, " "));

const currentBodyArbitrary = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        ...fragments,
        "* fix ([#721](https://github.com/webamigos/gatojs/issues/721))",
        "\n<!-- gato:release-body -->\n",
      ),
      fc.string({ maxLength: 20 }),
    ),
    { maxLength: 30 },
  )
  .map((parts) => parts.join(""));

describe("renderReleaseBody invariants", () => {
  test.prop([
    titleArbitrary,
    textArbitrary,
    currentBodyArbitrary,
    fc.uniqueArray(fc.integer({ min: 1, max: 999 }), { maxLength: 3 }),
  ])(
    "gives the same body when run on its own output",
    (title, body, currentBody, closingIssues) => {
      const pulls = [pull({ number: 721, title, body, closingIssues })];
      const first = renderReleaseBody(input({ pulls, currentBody }));
      const second = renderReleaseBody(
        input({ pulls, currentBody: first.body }),
      );

      expect(second.body).toBe(first.body);
      expect(second.fellBackToTitle).toEqual(first.fellBackToTitle);
    },
  );

  test.prop([textArbitrary, currentBodyArbitrary])(
    "has exactly one marker line whatever the pull request body",
    (body, currentBody) => {
      const result = renderReleaseBody(
        input({ pulls: [pull({ body })], currentBody }),
      );

      expect(
        result.body
          .split("\n")
          .filter((line) => line === "<!-- gato:release-body -->"),
      ).toHaveLength(1);
      expect(result.body.endsWith("\n")).toBe(true);
      expect(result.body.endsWith("\n\n")).toBe(false);
    },
  );

  test.prop([
    fc.array(fc.constantFrom("Aaaa. ", "word ", "longerword", "\n\n", "x"), {
      minLength: 200,
      maxLength: 700,
    }),
  ])("keeps a description within 601 characters", (parts) => {
    const description = pullDescription(parts.join(""));

    expect((description ?? "").length).toBeLessThanOrEqual(601);
  });

  test.prop([
    fc.array(fc.constantFrom("Aaaa. ", "word ", "longerword", "\n\n", "x"), {
      minLength: 400,
      maxLength: 1500,
    }),
  ])("keeps a check section within 1,501 characters", (parts) => {
    const check = checkAfterUpdate(`**After the update**\n\n${parts.join("")}`);

    expect((check ?? "").length).toBeLessThanOrEqual(1501);
  });

  test.prop([
    fc.integer({ min: 0, max: 120_000 }),
    fc.integer({ min: 0, max: 40 }),
  ])(
    "keeps the whole body within 60,000 characters",
    (bodyLength, pullCount) => {
      const currentBody = "* fix ([abc](u)), closes #3\n"
        .repeat(5000)
        .slice(0, bodyLength);
      const pulls = Array.from({ length: pullCount }, (_, index) =>
        pull({
          number: index + 1,
          title: `feat: ${"long title ".repeat(20)}`,
          body: `## What\n\n${"Aaaa. ".repeat(200)}\n\n**After the update**\n\n${"Bbbb. ".repeat(400)}`,
        }),
      );

      const result = renderReleaseBody(input({ pulls, currentBody }));

      expect(result.body.length).toBeLessThanOrEqual(60_000);
    },
  );
});
