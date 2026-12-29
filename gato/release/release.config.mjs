import createPreset from "conventional-changelog-conventionalcommits";
import { onlyClosingReferences } from "./closing-references.mjs";

export default {
  branches: ["main"],
  repositoryUrl: "git@github.com:webamigos/gatojs.git",
  tagFormat: "v${version}",
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        preset: "conventionalcommits",
        releaseRules: [
          { breaking: true, release: "minor" },
          { subject: "*\\[no release\\]*", release: false },
        ],
      },
    ],
    [
      "@semantic-release/release-notes-generator",
      {
        preset: "conventionalcommits",
        // WHY: the preset prints every #n of a commit body after "closes", also without a closing keyword.
        writerOpts: {
          transform: onlyClosingReferences(createPreset().writer.transform),
        },
      },
    ],
    [
      "@semantic-release/exec",
      {
        prepareCmd:
          "node gato/release/set-gato-version.mjs ${nextRelease.version} && node .gato/bin/gato.mjs state sync",
      },
    ],
    [
      "@semantic-release/git",
      {
        assets: [
          "gato/gato.json",
          ".gato/state.json",
          "gato/breaking-changes.json",
        ],
        message: "chore(release): ${nextRelease.version} [skip ci]",
      },
    ],
    "@semantic-release/github",
  ],
};
