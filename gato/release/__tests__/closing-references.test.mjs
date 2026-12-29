import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { onlyClosingReferences } from "../closing-references.mjs";
import config from "../release.config.mjs";

function optionsOf(name) {
  const plugin = config.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === name,
  );
  return plugin[1];
}

const parsedCommit = (references) => ({
  type: "feat",
  scope: "workflows",
  subject: "run a transition (#721)",
  hash: "0831b117ccdf",
  notes: [],
  references,
});

const context = {
  host: "https://github.com",
  owner: "webamigos",
  repository: "gatojs",
};

describe("onlyClosingReferences", () => {
  it("keeps only references that follow a closing keyword", () => {
    const transform = onlyClosingReferences(() => ({
      subject: "x",
      references: [
        { action: null, issue: "719" },
        { action: "Closes", issue: "700" },
      ],
    }));

    assert.deepEqual(transform({}, {}), {
      subject: "x",
      references: [{ action: "Closes", issue: "700" }],
    });
  });

  it("returns nothing for a commit the transform hides", () => {
    const transform = onlyClosingReferences(() => undefined);

    assert.equal(transform({ subject: "x", references: [] }, {}), undefined);
  });

  it("passes the commit and the context to the transform unchanged", () => {
    const commit = { subject: "x", references: [] };
    const transform = onlyClosingReferences((seenCommit, seenContext) => ({
      seenCommit,
      seenContext,
      references: [],
    }));

    const result = transform(commit, context);

    assert.equal(result.seenCommit, commit);
    assert.equal(result.seenContext, context);
  });
});

describe("release notes generator in release.config.mjs", () => {
  it("drops a reference without a closing keyword", () => {
    const { transform } = optionsOf(
      "@semantic-release/release-notes-generator",
    ).writerOpts;

    assert.equal(typeof transform, "function");
    const result = transform(
      parsedCommit([
        {
          action: null,
          owner: null,
          repository: null,
          issue: "719",
          raw: "#719",
          prefix: "#",
        },
      ]),
      context,
    );

    assert.deepEqual(result.references, []);
  });

  it("keeps a reference after a closing keyword", () => {
    const { transform } = optionsOf(
      "@semantic-release/release-notes-generator",
    ).writerOpts;

    const result = transform(
      parsedCommit([
        {
          action: "Closes",
          owner: null,
          repository: null,
          issue: "719",
          raw: "#719",
          prefix: "#",
        },
      ]),
      context,
    );

    assert.deepEqual(
      result.references.map((reference) => [reference.action, reference.issue]),
      [["Closes", "719"]],
    );
  });
});
