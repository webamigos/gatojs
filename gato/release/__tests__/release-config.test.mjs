import { describe, it } from "node:test";
import assert from "node:assert/strict";
import config from "../release.config.mjs";

function optionsOf(name) {
  const plugin = config.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === name,
  );
  return plugin[1];
}

describe("release.config.mjs", () => {
  it("commits every file that the release changes, also the breaking changes with their number", () => {
    assert.deepEqual(optionsOf("@semantic-release/git").assets, [
      "gato/gato.json",
      ".gato/state.json",
      "gato/breaking-changes.json",
    ]);
  });
});
