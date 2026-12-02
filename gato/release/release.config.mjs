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
      { preset: "conventionalcommits" },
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
          "kit/kit.json",
          "kit/modules/*.json",
          ".gato/state.json",
        ],
        message: "chore(release): ${nextRelease.version} [skip ci]",
      },
    ],
    "@semantic-release/github",
  ],
};
