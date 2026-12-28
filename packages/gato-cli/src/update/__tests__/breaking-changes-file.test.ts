import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readBreakingChanges } from "../breaking-changes.js";
import { compareVersions } from "../version.js";

const REPOSITORY = path.resolve(__dirname, "../../../../..");

// WHY: Stryker runs a copy of the package only, so the files of the repository are not there.
const present = existsSync(path.join(REPOSITORY, "gato/gato.json"));

describe.skipIf(!present)("gato/breaking-changes.json", () => {
  it("has the four older breaking releases with their texts", async () => {
    expect(await readBreakingChanges(REPOSITORY)).toEqual(
      expect.arrayContaining([
        {
          release: "0.114.0",
          module: "core",
          change: "Id columns change from text to uuid.",
          action:
            "There is no migration: an existing database must be reset, which deletes its data.",
        },
        {
          release: "0.119.0",
          module: "core",
          change:
            "Resend is no longer part of core, and `env.RESEND_API_KEY` is no longer in the core env.",
          action:
            "If you use RESEND_API_KEY or MAIL_PROVIDER=resend, run `npx gato add mail-resend`.",
        },
        {
          release: "0.135.0",
          module: "core",
          change:
            "`getUserAccountsQuery()` and `getOrganizationMembersQuery()` are removed.",
          action:
            "For a page use `listUserAccountsQuery(searchParams)` or `listOrganizationMembersQuery(searchParams)`. For a select write your own query: these two return one page.",
        },
        {
          release: "0.148.0",
          module: "storage",
          change:
            "`listObjects` and `listPrefixes` take the cursor in an object.",
          action:
            "Write `listObjects(scope, namespace, { cursor })`. An own `ObjectStorage` takes `options?: { cursor?: string }` in `list` and `listPrefixes`, and returns `size` for each file.",
        },
      ]),
    );
  });

  it("starts with the oldest release", async () => {
    const releases = (await readBreakingChanges(REPOSITORY)).map(
      ({ release }) => release,
    );

    expect(releases.slice(0, 4)).toEqual([
      "0.114.0",
      "0.119.0",
      "0.135.0",
      "0.148.0",
    ]);
  });

  it("names only modules that GatoJS has", async () => {
    const unknown = (await readBreakingChanges(REPOSITORY)).filter(
      ({ module }) =>
        !existsSync(path.join(REPOSITORY, "gato/modules", `${module}.json`)),
    );

    expect(unknown).toEqual([]);
  });

  it("has no number of a release that does not exist yet", async () => {
    const { version } = JSON.parse(
      readFileSync(path.join(REPOSITORY, "gato/gato.json"), "utf8"),
    ) as { version: string };
    const early = (await readBreakingChanges(REPOSITORY)).filter(
      ({ release }) =>
        release !== "next" && compareVersions(release, version) > 0,
    );

    expect(early).toEqual([]);
  });
});
