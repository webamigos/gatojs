import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IGNORE,
  prepareSplitProject,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { useGermanLocale } from "../../locales/__tests__/add-update-project.js";
import {
  CORE_ENTRY,
  NOTES_LINE,
  changeAuthModule,
  prepareUpdate,
  putEntries,
  runUpdate,
} from "./update-project.js";

// WHY: every test builds git repos through several subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const STORAGE_AND_UPLOADS = `[
  {
    "release": "0.2.0",
    "module": "storage",
    "change": "Storage changed.",
    "action": "Change storage."
  },
  {
    "release": "0.2.0",
    "module": "uploads",
    "change": "Uploads changed.",
    "action": "Change uploads."
  }
]
`;

afterEach(async () => {
  await removeTempDirs();
});

const about = (lines: string[], word: string) =>
  lines.filter((line) => line.startsWith(word));

describe("gato update names the breaking changes of the target", () => {
  it("prints only the entry of the module that was installed before, not of the module it adds", async () => {
    const setup = await prepareSplitProject({
      extra: putEntries(STORAGE_AND_UPLOADS),
    });

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(0);
    expect(lines).toContain("Installing module storage (required by uploads)");
    const start = lines.indexOf("Breaking changes since 0.1.0:");
    expect(lines.slice(start, start + 4)).toEqual([
      "Breaking changes since 0.1.0:",
      "  0.2.0 uploads: Uploads changed.",
      "    To do: Change uploads.",
      NOTES_LINE,
    ]);
    expect(lines.join("\n")).not.toContain("Storage changed.");
  });

  it("reads the list of the target, not of the installed version", async () => {
    const setup = await prepareUpdate({
      base: [
        putEntries(
          '[{ "release": "0.2.0", "module": "core", "change": "Wrong list.", "action": "Nothing." }]\n',
        ),
      ],
      target: [changeAuthModule, putEntries(CORE_ENTRY)],
    });

    const { lines } = await runUpdate(setup);

    expect(lines).toContain("  0.2.0 core: A changed.");
    expect(lines.join("\n")).not.toContain("Wrong list.");
  });

  it("prints an entry that is still unreleased in the target", async () => {
    const setup = await prepareUpdate({
      target: [
        putEntries(
          '[{ "release": "next", "module": "core", "change": "A changed.", "action": "Do B." }]\n',
        ),
      ],
    });

    const { lines } = await runUpdate(setup);

    expect(lines).toContain("  unreleased core: A changed.");
  });

  it("without an entry for the update prints only the release notes, once", async () => {
    const setup = await prepareUpdate({
      target: [
        changeAuthModule,
        putEntries(
          '[{ "release": "0.1.0", "module": "core", "change": "Old.", "action": "Nothing." }]\n',
        ),
      ],
    });

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(0);
    expect(about(lines, "Breaking changes")).toEqual([]);
    expect(about(lines, "Release notes")).toEqual([NOTES_LINE]);
  });

  it("with --dry-run prints the entry and the release notes, and writes nothing", async () => {
    const setup = await prepareUpdate({
      target: [changeAuthModule, putEntries(CORE_ENTRY)],
      project: [useGermanLocale],
    });
    const before = await snapshotDir(setup.dir, IGNORE);

    const { lines, exitCode, commands } = await runUpdate(setup, {
      dryRun: true,
    });

    expect(exitCode).toBe(0);
    expect(lines).toEqual([
      "Update plan for GatoJS 0.1.0 → 0.2.0 (project not changed)",
      "  updated        src/features/auth/module.ts",
      "Breaking changes since 0.1.0:",
      "  0.2.0 core: A changed.",
      "    To do: Do B.",
      NOTES_LINE,
    ]);
    expect(commands).toEqual([]);
    expect(await snapshotDir(setup.dir, IGNORE)).toEqual(before);
  });

  it("stops at a broken list in the target before it changes a file or the state", async () => {
    const setup = await prepareUpdate({
      target: [
        changeAuthModule,
        putEntries(
          '[{ "release": "0.2.0", "module": "core", "change": "A." }]\n',
        ),
      ],
    });
    const before = await snapshotDir(setup.dir, IGNORE);

    const { error, commands } = await runUpdate(setup);

    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain("gato/breaking-changes.json");
    expect(commands).toEqual([]);
    expect(await snapshotDir(setup.dir, IGNORE)).toEqual(before);
  });
});
