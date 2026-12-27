import { execFile } from "node:child_process";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IGNORE,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  prepareUpdate,
  runUpdate,
} from "../../update/__tests__/update-project.js";
import {
  AUTH_DE_PATH,
  AUTH_EN_PATH,
  AUTH_PL_PATH,
  CORE_DE_PATH,
  DEMO_DE_PATH,
  DEMO_EN,
  DEMO_EN_PATH,
  addEnglishOnlyProjectModule,
  commitAll,
  put,
  read,
  setProjectLocales,
  useGermanLocale,
} from "./add-update-project.js";

// WHY: every test builds git repos through several subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const exec = promisify(execFile);

const OLD_EN = `{
  "title": "Sign in",
  "hint": "Your account"
}
`;
const NEW_EN = `{
  "title": "Log in",
  "hint": "Your account",
  "new": "New"
}
`;
const HEADING = "Texts to translate:";
const NOTES_DE_PATH = "src/features/notes/i18n/de.json";

const file =
  (path: string, content: string) =>
  (dir: string): Promise<void> =>
    put(dir, path, content);

const about = (lines: string[]) =>
  lines.filter((line) => /old English|fill|creat|Texts to/.test(line));

const lineAbout = (lines: string[], text: string) =>
  lines.filter((line) => line.includes(text));

const german = (content: string) => [
  useGermanLocale,
  file(AUTH_DE_PATH, content),
];

afterEach(async () => {
  await removeTempDirs();
});

describe("gato update names the texts that wait for a translation", () => {
  it("fills the new key, keeps the old English copy and names both under one heading", async () => {
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [file(AUTH_EN_PATH, NEW_EN)],
      project: german('{ "title": "Sign in", "hint": "Ihr Konto" }\n'),
    });

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(0);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(`{
  "title": "Sign in",
  "hint": "Ihr Konto",
  "new": "New"
}
`);
    const start = lines.indexOf(HEADING);
    expect(lines.slice(start, start + 3)).toEqual([
      HEADING,
      "  filled 1 key in src/features/auth/i18n/de.json: new",
      "  old English in src/features/auth/i18n/de.json: title",
    ]);
    expect(lineAbout(lines, "de.json")).toHaveLength(2);
  });

  it("with --dry-run names both and changes no file", async () => {
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [file(AUTH_EN_PATH, NEW_EN)],
      project: german('{ "title": "Sign in", "hint": "Ihr Konto" }\n'),
    });
    const before = await snapshotDir(setup.dir, IGNORE);

    const { lines } = await runUpdate(setup, { dryRun: true });

    const start = lines.indexOf(HEADING);
    expect(lines.slice(start, start + 3)).toEqual([
      HEADING,
      "  would fill 1 key in src/features/auth/i18n/de.json: new",
      "  old English in src/features/auth/i18n/de.json: title",
    ]);
    expect(await snapshotDir(setup.dir, IGNORE)).toEqual(before);
  });

  it("does not write a file in which it only found an old copy", async () => {
    const unformatted = '{"title":"Sign in",\n\n      "hint":"Ihr Konto"}';
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [
        file(
          AUTH_EN_PATH,
          '{\n  "title": "Log in",\n  "hint": "Your account"\n}\n',
        ),
      ],
      project: german(unformatted),
    });

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(0);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(unformatted);
    expect(about(lines).slice(0, 2)).toEqual([
      HEADING,
      "  old English in src/features/auth/i18n/de.json: title",
    ]);
    expect(lineAbout(lines, "de.json")).toHaveLength(1);
  });

  it("names two old copies of one file in one line", async () => {
    const setup = await prepareUpdate({
      base: [
        file(
          AUTH_EN_PATH,
          '{\n  "title": "Sign in",\n  "form": { "title": "Your data" }\n}\n',
        ),
      ],
      target: [
        file(
          AUTH_EN_PATH,
          '{\n  "title": "Log in",\n  "form": { "title": "Your details" }\n}\n',
        ),
      ],
      project: german(
        '{ "title": "Sign in", "form": { "title": "Your data" } }\n',
      ),
    });

    const { lines } = await runUpdate(setup);

    expect(lineAbout(lines, "de.json")).toEqual([
      "  old English in src/features/auth/i18n/de.json: title, form.title",
    ]);
  });

  it("does not name a translation, also when it differs from the old English only in case", async () => {
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [
        file(
          AUTH_EN_PATH,
          '{\n  "title": "Log in",\n  "hint": "Your account"\n}\n',
        ),
      ],
      project: german('{ "title": "sign in", "hint": "Your account" }\n'),
    });

    const { lines } = await runUpdate(setup);

    expect(about(lines)).toEqual([]);
  });

  describe("when the project has its own English text", () => {
    const base = `{
  "title": "Sign in",
  "a": "A",
  "b": "B",
  "c": "C",
  "d": "D",
  "last": "Last"
}
`;
    const target = `{
  "title": "Sign in",
  "a": "A",
  "b": "B",
  "c": "C",
  "d": "D",
  "last": "The last"
}
`;
    const ownEnglish = `{
  "title": "Hello",
  "a": "A",
  "b": "B",
  "c": "C",
  "d": "D",
  "last": "Last"
}
`;
    const mergedEnglish = `{
  "title": "Hello",
  "a": "A",
  "b": "B",
  "c": "C",
  "d": "D",
  "last": "The last"
}
`;

    it.each([
      ["a copy of the text of the project", "Hello"],
      ["a copy of the older text of GatoJS", "Sign in"],
    ])(
      "does not name %s when the update leaves that text alone",
      async (_name, title) => {
        const germanText = `{ "title": "${title}", "a": "Ä", "b": "B", "c": "C", "d": "D", "last": "Letzte" }\n`;
        const setup = await prepareUpdate({
          base: [file(AUTH_EN_PATH, base)],
          target: [file(AUTH_EN_PATH, target)],
          project: [...german(germanText), file(AUTH_EN_PATH, ownEnglish)],
        });

        const { lines, exitCode } = await runUpdate(setup);

        expect(exitCode).toBe(0);
        expect(await read(setup.dir, AUTH_EN_PATH)).toBe(mergedEnglish);
        expect(await read(setup.dir, AUTH_DE_PATH)).toBe(germanText);
        expect(about(lines)).toEqual([]);
      },
    );
  });

  it("says that a new file must be translated whole", async () => {
    const setup = await prepareUpdate({
      modules: ["demo"],
      target: [file(DEMO_EN_PATH, DEMO_EN)],
      project: [useGermanLocale],
    });

    const { lines } = await runUpdate(setup);

    expect(await read(setup.dir, DEMO_DE_PATH)).toBe(DEMO_EN);
    expect(lineAbout(lines, "de.json")).toEqual([
      "  created src/features/demo/i18n/de.json: translate the whole file",
    ]);
  });

  it("with --dry-run names a file that it would create", async () => {
    const setup = await prepareUpdate({
      modules: ["demo"],
      target: [file(DEMO_EN_PATH, DEMO_EN)],
      project: [useGermanLocale],
    });

    const { lines } = await runUpdate(setup, { dryRun: true });

    expect(lineAbout(lines, "de.json")).toEqual([
      "  would create src/features/demo/i18n/de.json",
    ]);
  });

  it("fills a German file that the project had before GatoJS had the English one", async () => {
    const setup = await prepareUpdate({
      modules: ["demo"],
      target: [
        file(
          DEMO_EN_PATH,
          '{\n  "title": "Demo",\n  "subtitle": "A demo"\n}\n',
        ),
      ],
      project: [useGermanLocale, file(DEMO_DE_PATH, '{ "title": "Demo" }\n')],
    });

    const { lines } = await runUpdate(setup);

    expect(lineAbout(lines, "de.json")).toEqual([
      "  filled 1 key in src/features/demo/i18n/de.json: subtitle",
    ]);
  });

  it("does not look at the Polish and English files that GatoJS ships", async () => {
    const polish = '{\n  "title": "Sign in",\n  "hint": "Twoje konto"\n}\n';
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN), file(AUTH_PL_PATH, polish)],
      target: [file(AUTH_EN_PATH, NEW_EN)],
      project: [(dir) => setProjectLocales(dir, ["pl", "en"], "pl")],
    });

    const { lines } = await runUpdate(setup);

    expect(about(lines)).toEqual([]);
    expect(lineAbout(lines, "pl.json")).toEqual([]);
    expect(await read(setup.dir, AUTH_PL_PATH)).toBe(polish);
  });

  it("does not name copies in a module of the project, whose English it does not change", async () => {
    const notes = '{ "title": "Notes" }\n';
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [
        file(
          AUTH_EN_PATH,
          '{\n  "title": "Log in",\n  "hint": "Your account"\n}\n',
        ),
      ],
      project: [
        ...german('{ "title": "Anmelden", "hint": "Ihr Konto" }\n'),
        addEnglishOnlyProjectModule,
        file(NOTES_DE_PATH, notes),
      ],
    });

    const { lines } = await runUpdate(setup);

    expect(about(lines)).toEqual([]);
    expect(await read(setup.dir, NOTES_DE_PATH)).toBe(notes);
  });

  it("with a conflict changes no German file and names no text", async () => {
    const text = '{ "title": "Sign in", "hint": "Ihr Konto" }\n';
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [
        file(AUTH_EN_PATH, NEW_EN),
        file("src/features/auth/module.ts", "export default { a: 2 };\n"),
      ],
      project: [
        ...german(text),
        file("src/features/auth/module.ts", "export default { a: 3 };\n"),
      ],
    });

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(1);
    expect(about(lines)).toEqual([]);
    expect(lineAbout(lines, "de.json")).toEqual([]);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(text);
    const { stdout } = await exec(
      "git",
      ["status", "--porcelain", AUTH_DE_PATH, CORE_DE_PATH],
      { cwd: setup.dir },
    );
    expect(stdout).toBe("");
  });

  it("names an old copy only in the update that changes the English text", async () => {
    const setup = await prepareUpdate({
      base: [file(AUTH_EN_PATH, OLD_EN)],
      target: [file(AUTH_EN_PATH, NEW_EN)],
      project: german('{ "title": "Sign in", "hint": "Ihr Konto" }\n'),
    });
    const first = await runUpdate(setup);
    await commitAll(setup.dir);
    const next = join(await makeTempDir("gato-update-next-"), "kit");
    await cp(setup.targetKitDir, next, { recursive: true });
    await put(
      next,
      "gato/gato.json",
      (await read(next, "gato/gato.json")).replace(
        '"version": "0.2.0"',
        '"version": "0.3.0"',
      ),
    );
    await put(
      next,
      AUTH_EN_PATH,
      '{\n  "title": "Log in",\n  "hint": "Your profile",\n  "new": "New"\n}\n',
    );

    const second = await runUpdate(
      { dir: setup.dir, baseKitDir: setup.targetKitDir, targetKitDir: next },
      { version: "0.3.0" },
    );

    expect(lineAbout(first.lines, "old English in")).toHaveLength(1);
    expect(second.exitCode).toBe(0);
    expect(second.lines).toContain(
      "  updated        src/features/auth/i18n/en.json",
    );
    expect(about(second.lines)).toEqual([]);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(`{
  "title": "Sign in",
  "hint": "Ihr Konto",
  "new": "New"
}
`);
  });
});

describe("gato update with more than ten texts in one file", () => {
  const TWELVE_OLD = `{
  "k1": "Old 1",
  "k2": "Old 2",
  "k3": "Old 3",
  "k4": "Old 4",
  "k5": "Old 5",
  "k6": "Old 6",
  "k7": "Old 7",
  "k8": "Old 8",
  "k9": "Old 9",
  "k10": "Old 10",
  "k11": "Old 11",
  "k12": "Old 12"
}
`;
  const TWELVE_NEW = `{
  "k1": "New 1",
  "k2": "New 2",
  "k3": "New 3",
  "k4": "New 4",
  "k5": "New 5",
  "k6": "New 6",
  "k7": "New 7",
  "k8": "New 8",
  "k9": "New 9",
  "k10": "New 10",
  "k11": "New 11",
  "k12": "New 12"
}
`;
  const copies = {
    base: [file(AUTH_EN_PATH, TWELVE_OLD)],
    target: [file(AUTH_EN_PATH, TWELVE_NEW)],
    project: german(TWELVE_OLD),
  };
  const missing = {
    base: [file(AUTH_EN_PATH, "{}\n")],
    target: [file(AUTH_EN_PATH, TWELVE_NEW)],
    project: german("{}\n"),
  };

  it.each([
    [
      "filled keys",
      missing,
      "  filled 12 keys in src/features/auth/i18n/de.json: k1, k2, k3, k4, k5, k6, k7, k8, k9, k10 and 2 more",
    ],
    [
      "old copies",
      copies,
      "  old English in src/features/auth/i18n/de.json: k1, k2, k3, k4, k5, k6, k7, k8, k9, k10 and 2 more",
    ],
  ])("names ten %s and counts the rest", async (_name, input, line) => {
    const { lines } = await runUpdate(await prepareUpdate(input));

    expect(lineAbout(lines, "de.json")).toEqual([line]);
  });

  it.each([
    [
      "filled keys",
      missing,
      "  would fill 12 keys in src/features/auth/i18n/de.json: k1, k2, k3, k4, k5, k6, k7, k8, k9, k10, k11, k12",
    ],
    [
      "old copies",
      copies,
      "  old English in src/features/auth/i18n/de.json: k1, k2, k3, k4, k5, k6, k7, k8, k9, k10, k11, k12",
    ],
  ])("names all %s in a dry run", async (_name, input, line) => {
    const { lines } = await runUpdate(await prepareUpdate(input), {
      dryRun: true,
    });

    expect(lineAbout(lines, "de.json")).toEqual([line]);
  });
});
