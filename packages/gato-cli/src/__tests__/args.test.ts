import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  parseAddArgs,
  parseCreateArgs,
  parseDoctorArgs,
  parseEjectArgs,
  parseListArgs,
  parseRemoveArgs,
  parseUpdateArgs,
} from "../args.js";
import { LATEST } from "../update/version.js";

describe("parseCreateArgs", () => {
  it("brak katalogu zgłasza Specify the project directory", () => {
    expect(() => parseCreateArgs([])).toThrow("Specify the project directory");
  });

  it("sam cel dostaje wartości domyślne", () => {
    expect(parseCreateArgs(["acme"])).toEqual({
      target: "acme",
      modules: null,
      locales: null,
      defaultLocale: null,
      title: null,
      name: null,
      adminEmail: null,
      yes: false,
      setup: false,
      install: true,
      git: true,
      kit: null,
      cliSource: null,
    });
  });

  it("--modules bez wartości jest pustą listą, nie listą z pustym napisem", () => {
    expect(parseCreateArgs(["acme", "--modules", ""]).modules).toEqual([]);
  });

  it("--modules a,b daje dwa moduły", () => {
    expect(parseCreateArgs(["acme", "--modules", "a,b"]).modules).toEqual([
      "a",
      "b",
    ]);
  });

  it("brak --modules daje null", () => {
    expect(parseCreateArgs(["acme"]).modules).toBeNull();
  });

  it("--locales pl,en i --locales pl są poprawne", () => {
    expect(parseCreateArgs(["acme", "--locales", "pl,en"]).locales).toEqual([
      "pl",
      "en",
    ]);
    expect(parseCreateArgs(["acme", "--locales", "pl"]).locales).toEqual([
      "pl",
    ]);
  });

  it("--no-install ustawia install false, --no-git ustawia git false", () => {
    const parsed = parseCreateArgs(["acme", "--no-install", "--no-git"]);
    expect(parsed.install).toBe(false);
    expect(parsed.git).toBe(false);
  });

  it("--setup z --no-install zgłasza błąd", () => {
    expect(() => parseCreateArgs(["acme", "--setup", "--no-install"])).toThrow(
      "--setup needs dependencies installed (drop --no-install)",
    );
  });

  it("--setup bez --no-install ustawia setup true", () => {
    expect(parseCreateArgs(["acme", "--setup"]).setup).toBe(true);
  });

  it("czyta --title, --admin-email, --yes i --source", () => {
    expect(
      parseCreateArgs([
        "acme",
        "--title",
        "Sklep Acme",
        "--admin-email",
        "a@x.pl",
        "--yes",
        "--source",
        "/opt/wa-kit",
      ]),
    ).toMatchObject({
      target: "acme",
      title: "Sklep Acme",
      adminEmail: "a@x.pl",
      yes: true,
      kit: "/opt/wa-kit",
    });
  });

  it("flagi mogą stać przed celem", () => {
    expect(parseCreateArgs(["--yes", "acme"])).toMatchObject({
      target: "acme",
      yes: true,
    });
  });
});

describe("parseCreateArgs --cli-source", () => {
  it("without --cli-source cliSource is null", () => {
    expect(parseCreateArgs(["app"]).cliSource).toBeNull();
  });

  it("--cli-source <path> sets cliSource and keeps the target", () => {
    expect(
      parseCreateArgs(["app", "--cli-source", "/t/gato-cli-0.2.0.tgz"]),
    ).toEqual({
      target: "app",
      modules: null,
      locales: null,
      defaultLocale: null,
      title: null,
      name: null,
      adminEmail: null,
      yes: false,
      setup: false,
      install: true,
      git: true,
      kit: null,
      cliSource: "/t/gato-cli-0.2.0.tgz",
    });
  });

  it("--cli-source=<path> sets cliSource", () => {
    expect(
      parseCreateArgs(["app", "--cli-source=pack/gato-cli-0.2.0.tgz"])
        .cliSource,
    ).toBe("pack/gato-cli-0.2.0.tgz");
  });

  it("--cli-source before the target does not take the target as its value", () => {
    expect(parseCreateArgs(["--cli-source", "/t/x.tgz", "app"])).toMatchObject({
      target: "app",
      cliSource: "/t/x.tgz",
    });
  });

  it("the --cli-source value alone is not a project directory", () => {
    expect(() => parseCreateArgs(["--cli-source", "/t/x.tgz"])).toThrow(
      "Specify the project directory",
    );
  });

  it("--cli-source does not change --source", () => {
    expect(
      parseCreateArgs(["app", "--source", "/k", "--cli-source", "/t/x.tgz"]),
    ).toMatchObject({ kit: "/k", cliSource: "/t/x.tgz" });
  });

  it.each([
    [["app", "--cli-source="]],
    [["app", "--cli-source"]],
    [["app", "--cli-source", ""]],
    [["app", "--cli-source", "--yes"]],
  ])("%j reports Option --cli-source needs a value", (argv) => {
    expect(messageOf(() => parseCreateArgs(argv))).toBe(
      "Option --cli-source needs a value",
    );
  });
});

describe("parseAddArgs", () => {
  it("sam moduł dostaje wartości domyślne", () => {
    expect(parseAddArgs(["demo"])).toEqual({
      modules: ["demo"],
      kit: null,
      install: true,
    });
  });

  it("czyta --no-install i --source", () => {
    expect(parseAddArgs(["demo", "--no-install", "--source", "x"])).toEqual({
      modules: ["demo"],
      kit: "x",
      install: false,
    });
  });

  it("brak modułu zgłasza Specify the module name", () => {
    expect(() => parseAddArgs([])).toThrow("Specify the module name");
  });

  it("keeps several names in the given order", () => {
    expect(parseAddArgs(["uploads", "webhooks", "--no-install"])).toEqual({
      modules: ["uploads", "webhooks"],
      kit: null,
      install: false,
    });
    expect(parseAddArgs(["webhooks", "uploads", "jobs"]).modules).toEqual([
      "webhooks",
      "uploads",
      "jobs",
    ]);
  });

  it("reads options placed before and between the names", () => {
    expect(
      parseAddArgs(["--no-install", "uploads", "--source", "x", "webhooks"]),
    ).toEqual({ modules: ["uploads", "webhooks"], kit: "x", install: false });
  });

  it("options without a name report Specify the module name", () => {
    expect(() => parseAddArgs(["--no-install", "--source", "x"])).toThrow(
      "Specify the module name",
    );
  });

  it("an unknown option after the second name is an error", () => {
    expect(() => parseAddArgs(["uploads", "webhooks", "--force"])).toThrow(
      "Unknown option: --force",
    );
  });

  test.prop([
    fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/), {
      minLength: 1,
      maxLength: 6,
    }),
  ])("any list of different names comes back unchanged", (names) => {
    expect(parseAddArgs(names)).toEqual({
      modules: names,
      kit: null,
      install: true,
    });
  });
});

describe("parseRemoveArgs", () => {
  it("sama nazwa modułu dostaje wartości domyślne", () => {
    expect(parseRemoveArgs(["demo"])).toEqual({
      module: "demo",
      force: false,
      install: true,
    });
  });

  it("--force i --no-install zmieniają flagi", () => {
    expect(parseRemoveArgs(["demo", "--force", "--no-install"])).toEqual({
      module: "demo",
      force: true,
      install: false,
    });
  });

  it("brak nazwy modułu zgłasza Specify the module name", () => {
    expect(() => parseRemoveArgs([])).toThrow("Specify the module name");
  });
});

describe("parseUpdateArgs", () => {
  it("sama wersja dostaje wartości domyślne", () => {
    expect(parseUpdateArgs(["0.2.0"])).toEqual({
      version: "0.2.0",
      kit: null,
      fromKit: null,
      dryRun: false,
      install: true,
    });
  });

  it("czyta --source, --dry-run, --no-install i --from-source", () => {
    expect(
      parseUpdateArgs([
        "0.2.0",
        "--source",
        "/k",
        "--dry-run",
        "--no-install",
        "--from-source",
        "/c",
      ]),
    ).toEqual({
      version: "0.2.0",
      kit: "/k",
      fromKit: "/c",
      dryRun: true,
      install: false,
    });
  });

  it("--no-install bez innych opcji ustawia tylko install false", () => {
    expect(parseUpdateArgs(["0.2.0", "--no-install"])).toEqual({
      version: "0.2.0",
      kit: null,
      fromKit: null,
      dryRun: false,
      install: false,
    });
  });

  it("--dry-run nie wyłącza instalacji", () => {
    expect(parseUpdateArgs(["0.2.0", "--dry-run"]).install).toBe(true);
  });

  it("opcje przed wersją są czytane tak samo", () => {
    expect(parseUpdateArgs(["--source=/k", "1.10.3-rc.1"])).toEqual({
      version: "1.10.3-rc.1",
      kit: "/k",
      fromKit: null,
      dryRun: false,
      install: true,
    });
  });

  it.each([[[]], [["--dry-run"]]])(
    "%j without a version names latest",
    (argv) => {
      expect(messageOf(() => parseUpdateArgs(argv))).toBe(
        "Specify the GatoJS version, or use latest: npx gato update latest",
      );
    },
  );

  it("latest is accepted in place of a version", () => {
    expect(LATEST).toBe("latest");
    expect(parseUpdateArgs(["latest"])).toEqual({
      version: "latest",
      kit: null,
      fromKit: null,
      dryRun: false,
      install: true,
    });
  });

  it("latest works with --dry-run, --no-install and --source", () => {
    expect(
      parseUpdateArgs([
        "--dry-run",
        "latest",
        "--no-install",
        "--source",
        "/k",
      ]),
    ).toEqual({
      version: "latest",
      kit: "/k",
      fromKit: null,
      dryRun: true,
      install: false,
    });
  });

  it("latest takes no second version", () => {
    expect(messageOf(() => parseUpdateArgs(["latest", "0.2.0"]))).toBe(
      "Unexpected argument: 0.2.0",
    );
  });

  it.each([
    ["Latest", "Invalid version: Latest; use a version like 0.2.0"],
    ["newest", "Invalid version: newest; use a version like 0.2.0"],
  ])("the word %s is not a version", (value, message) => {
    expect(messageOf(() => parseUpdateArgs([value]))).toBe(message);
  });

  it("nadmiarowy argument zgłasza Nieoczekiwany argument", () => {
    expect(messageOf(() => parseUpdateArgs(["0.2.0", "x"]))).toBe(
      "Unexpected argument: x",
    );
  });

  it.each([
    [["0.2.0", "--source="], "Option --source needs a value"],
    [["0.2.0", "--source", ""], "Option --source needs a value"],
    [["0.2.0", "--source"], "Option --source needs a value"],
    [["0.2.0", "--from-source="], "Option --from-source needs a value"],
    [["0.2.0", "--from-source"], "Option --from-source needs a value"],
  ])("%j zgłasza %s", (argv, message) => {
    expect(messageOf(() => parseUpdateArgs(argv))).toBe(message);
  });

  it("nieznana opcja zgłasza Nieznana opcja", () => {
    expect(messageOf(() => parseUpdateArgs(["0.2.0", "--force"]))).toBe(
      "Unknown option: --force",
    );
  });

  it("flaga z wartością jest odrzucana", () => {
    expect(messageOf(() => parseUpdateArgs(["0.2.0", "--dry-run=1"]))).toBe(
      "Option --dry-run takes no value",
    );
  });

  it.each(["v1", "v0.2.0", "0.2", "01.2.0"])(
    "nieprawidłowa wersja %s zgłasza błąd parseVersion",
    (value) => {
      expect(messageOf(() => parseUpdateArgs([value]))).toBe(
        `Invalid version: ${value}; use a version like 0.2.0`,
      );
    },
  );
});

describe("parseListArgs", () => {
  it("bez argumentów kit jest null", () => {
    expect(parseListArgs([])).toEqual({ kit: null });
  });

  it("--source x przekazuje źródło kitu", () => {
    expect(parseListArgs(["--source", "x"])).toEqual({ kit: "x" });
  });

  it("argument pozycyjny jest odrzucany z komunikatem Nieoczekiwany argument", () => {
    expect(() => parseListArgs(["x"])).toThrow("Unexpected argument: x");
  });
});

describe("nadmiarowe argumenty pozycyjne", () => {
  it("parseRemoveArgs zgłasza pierwszy nadmiarowy argument", () => {
    expect(() => parseRemoveArgs(["auth", "extra"])).toThrow(
      "Unexpected argument: extra",
    );
  });

  it("parseCreateArgs zgłasza nadmiarowy argument", () => {
    expect(() => parseCreateArgs(["acme", "extra"])).toThrow(
      "Unexpected argument: extra",
    );
  });

  it("parseCreateArgs przy dwóch nadmiarowych zgłasza pierwszy z nich", () => {
    expect(() => parseCreateArgs(["acme", "b", "c"])).toThrow(
      "Unexpected argument: b",
    );
  });

  it("parseRemoveArgs przy dwóch nadmiarowych zgłasza pierwszy z nich", () => {
    expect(() => parseRemoveArgs(["auth", "b", "c"])).toThrow(
      "Unexpected argument: b",
    );
  });

  it("flaga przed celem nie zmienia liczenia nadmiarowych argumentów w create", () => {
    expect(() => parseCreateArgs(["--yes", "acme", "extra"])).toThrow(
      "Unexpected argument: extra",
    );
  });
});

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("Oczekiwano błędu");
}

describe("błędy opcji po polsku", () => {
  it("nieznana długa opcja", () => {
    expect(() => parseAddArgs(["auth", "--foo"])).toThrow(
      "Unknown option: --foo",
    );
    expect(messageOf(() => parseAddArgs(["auth", "--foo"]))).toBe(
      "Unknown option: --foo",
    );
  });

  it("nieznana krótka opcja", () => {
    expect(messageOf(() => parseAddArgs(["auth", "-x"]))).toBe(
      "Unknown option: -x",
    );
  });

  it("nieznana opcja w list, create i remove", () => {
    expect(messageOf(() => parseListArgs(["--foo"]))).toBe(
      "Unknown option: --foo",
    );
    expect(messageOf(() => parseCreateArgs(["acme", "--foo"]))).toBe(
      "Unknown option: --foo",
    );
    expect(messageOf(() => parseRemoveArgs(["auth", "--foo"]))).toBe(
      "Unknown option: --foo",
    );
  });

  it("opcja z wartością bez wartości", () => {
    expect(messageOf(() => parseAddArgs(["auth", "--source"]))).toBe(
      "Option --source needs a value",
    );
    expect(messageOf(() => parseCreateArgs(["acme", "--title"]))).toBe(
      "Option --title needs a value",
    );
  });

  it("opcja z wartością, po której stoi inna opcja", () => {
    expect(
      messageOf(() => parseAddArgs(["auth", "--source", "--no-install"])),
    ).toBe("Option --source needs a value");
  });

  it("flaga z wartością", () => {
    expect(messageOf(() => parseRemoveArgs(["auth", "--force=1"]))).toBe(
      "Option --force takes no value",
    );
  });

  it.each([
    () => parseAddArgs(["auth", "--foo"]),
    () => parseAddArgs(["auth", "-x"]),
    () => parseAddArgs(["auth", "--source"]),
    () => parseAddArgs(["auth", "--source", "--no-install"]),
    () => parseRemoveArgs(["auth", "--force=1"]),
    () => parseListArgs(["--foo"]),
    () => parseCreateArgs(["acme", "--title"]),
  ])("komunikat nie jest surowym tekstem parseArgs z Node", (run) => {
    const message = messageOf(run);
    expect(message).not.toContain("Unknown option '");
    expect(message).not.toContain("argument missing");
    expect(message).not.toContain("ambiguous");
    expect(message).not.toContain("does not take");
    expect(message).not.toContain("Option '");
  });
});

describe("pusta wartość --source", () => {
  it.each([
    ["add --source=", () => parseAddArgs(["demo", "--source="])],
    [
      "add --source z pustym argumentem",
      () => parseAddArgs(["demo", "--source", ""]),
    ],
    ["list --source=", () => parseListArgs(["--source="])],
    [
      "list --source z pustym argumentem",
      () => parseListArgs(["--source", ""]),
    ],
    ["create --source=", () => parseCreateArgs(["acme", "--source="])],
    [
      "create --source z pustym argumentem",
      () => parseCreateArgs(["acme", "--source", ""]),
    ],
  ])("%s zgłasza Option --source needs a value", (_nazwa, run) => {
    expect(messageOf(run)).toBe("Option --source needs a value");
  });

  it("niepusty --source jest przekazywany w add, list i create", () => {
    expect(parseAddArgs(["demo", "--source", "x"]).kit).toBe("x");
    expect(parseListArgs(["--source=x"]).kit).toBe("x");
    expect(parseCreateArgs(["acme", "--source", "x"]).kit).toBe("x");
  });

  it("brak --source daje null w add, list i create", () => {
    expect(parseAddArgs(["demo"]).kit).toBeNull();
    expect(parseListArgs([]).kit).toBeNull();
    expect(parseCreateArgs(["acme"]).kit).toBeNull();
  });

  it("pusty --title i --admin-email pozostają dozwolone", () => {
    expect(parseCreateArgs(["acme", "--title", ""]).title).toBe("");
    expect(parseCreateArgs(["acme", "--admin-email", ""]).adminEmail).toBe("");
  });

  it("pusty --modules nadal oznacza brak modułów", () => {
    expect(parseCreateArgs(["acme", "--modules", ""]).modules).toEqual([]);
  });
});

describe("rozróżnianie opcji z wartością i flag w komunikatach", () => {
  it("nieznana opcja z wartością po znaku równości podaje samą nazwę", () => {
    expect(messageOf(() => parseAddArgs(["auth", "--foo=bar"]))).toBe(
      "Unknown option: --foo",
    );
  });

  it("flaga z wartością nie przyjmuje wartości także tam, gdzie istnieje opcja string", () => {
    expect(messageOf(() => parseAddArgs(["auth", "--no-install=1"]))).toBe(
      "Option --no-install takes no value",
    );
    expect(messageOf(() => parseCreateArgs(["acme", "--no-git=1"]))).toBe(
      "Option --no-git takes no value",
    );
    expect(messageOf(() => parseCreateArgs(["acme", "--setup=1"]))).toBe(
      "Option --setup takes no value",
    );
  });

  it("flaga z wartością w remove, gdzie nie ma opcji string", () => {
    expect(messageOf(() => parseRemoveArgs(["auth", "--force=1"]))).toBe(
      "Option --force takes no value",
    );
    expect(messageOf(() => parseRemoveArgs(["auth", "--no-install=1"]))).toBe(
      "Option --no-install takes no value",
    );
  });

  it("opcja string bez wartości wymaga wartości w create i list", () => {
    expect(messageOf(() => parseCreateArgs(["acme", "--source"]))).toBe(
      "Option --source needs a value",
    );
    expect(messageOf(() => parseListArgs(["--source"]))).toBe(
      "Option --source needs a value",
    );
    expect(messageOf(() => parseCreateArgs(["acme", "--admin-email"]))).toBe(
      "Option --admin-email needs a value",
    );
  });

  it("opcja string zakończona flagą wymaga wartości", () => {
    expect(
      messageOf(() => parseAddArgs(["auth", "--source", "--no-install"])),
    ).toBe("Option --source needs a value");
  });
});

describe("parseDoctorArgs", () => {
  it("--files gives files true", () => {
    expect(parseDoctorArgs(["--files"])).toEqual({
      files: true,
      jobs: false,
      agents: false,
    });
  });

  it("rejects an extra positional argument", () => {
    expect(messageOf(() => parseDoctorArgs(["--files", "x"]))).toBe(
      "Unexpected argument: x",
    );
  });

  it("rejects an unknown option", () => {
    expect(messageOf(() => parseDoctorArgs(["--files", "--foo"]))).toBe(
      "Unknown option: --foo",
    );
  });

  it("rejects a value given to --files", () => {
    expect(messageOf(() => parseDoctorArgs(["--files=1"]))).toBe(
      "Option --files takes no value",
    );
  });
});

describe("parseEjectArgs", () => {
  it("file with --reason gives the file, the reason, undo false and no kit", () => {
    expect(parseEjectArgs(["src/a.ts", "--reason", "custom login"])).toEqual({
      file: "src/a.ts",
      reason: "custom login",
      undo: false,
      kit: null,
    });
  });

  it("--reason before the file is accepted", () => {
    expect(parseEjectArgs(["--reason", "custom login", "src/a.ts"])).toEqual({
      file: "src/a.ts",
      reason: "custom login",
      undo: false,
      kit: null,
    });
  });

  it("--undo with a file gives undo true and no reason", () => {
    expect(parseEjectArgs(["--undo", "src/a.ts"])).toEqual({
      file: "src/a.ts",
      reason: null,
      undo: true,
      kit: null,
    });
  });

  it("--undo with --source passes the kit source", () => {
    expect(parseEjectArgs(["--undo", "src/a.ts", "--source", "/k"])).toEqual({
      file: "src/a.ts",
      reason: null,
      undo: true,
      kit: "/k",
    });
  });

  it.each([
    [[], "Specify the file to eject"],
    [["--reason", "x"], "Specify the file to eject"],
    [["--undo"], "Specify the file to eject"],
    [["src/a.ts"], 'Specify why the file is ejected: --reason "<why>"'],
    [
      ["src/a.ts", "--reason", "   "],
      'Specify why the file is ejected: --reason "<why>"',
    ],
    [
      ["src/a.ts", "--reason="],
      'Specify why the file is ejected: --reason "<why>"',
    ],
    [["--undo", "src/a.ts", "--reason", "x"], "--undo takes no --reason"],
    [
      ["src/a.ts", "--reason", "x", "--source", "/k"],
      "--source is only used with --undo",
    ],
    [["src/a.ts", "b", "--reason", "x"], "Unexpected argument: b"],
    [["--undo", "src/a.ts", "b"], "Unexpected argument: b"],
    [["src/a.ts", "--reason", "x", "--force"], "Unknown option: --force"],
    [["--undo=1", "src/a.ts"], "Option --undo takes no value"],
    [["--undo", "src/a.ts", "--source="], "Option --source needs a value"],
  ])("%j reports %s", (argv, message) => {
    expect(messageOf(() => parseEjectArgs(argv))).toBe(message);
  });
});

describe("the retired kit flags", () => {
  it.each([
    ["update --kit", () => parseUpdateArgs(["1.0.0", "--kit", "x"]), "--kit"],
    ["update --kit=", () => parseUpdateArgs(["1.0.0", "--kit=x"]), "--kit"],
    [
      "update --from-kit",
      () => parseUpdateArgs(["1.0.0", "--from-kit", "x"]),
      "--from-kit",
    ],
    ["add --kit", () => parseAddArgs(["demo", "--kit", "x"]), "--kit"],
    ["list --kit", () => parseListArgs(["--kit", "x"]), "--kit"],
    ["create --kit", () => parseCreateArgs(["acme", "--kit", "x"]), "--kit"],
    [
      "eject --undo --kit",
      () => parseEjectArgs(["--undo", "src/a.ts", "--kit", "/k"]),
      "--kit",
    ],
  ])("%s is rejected as an unknown option", (_name, run, option) => {
    expect(messageOf(run)).toBe(`Unknown option: ${option}`);
  });

  it("update accepts --from-source and --source together", () => {
    expect(
      parseUpdateArgs(["2.0.0", "--from-source", "/t", "--source", "/s"]),
    ).toMatchObject({ version: "2.0.0", kit: "/s", fromKit: "/t" });
  });
});

describe("parseCreateArgs --name", () => {
  it.each([
    [["frontend", "--name", "acme-portal"]],
    [["frontend", "--name=acme-portal"]],
    [["--name", "acme-portal", "frontend"]],
  ])("%j sets the name and keeps the target", (argv) => {
    expect(parseCreateArgs(argv)).toMatchObject({
      target: "frontend",
      name: "acme-portal",
      title: null,
    });
  });

  it.each([
    [["frontend", "--name"]],
    [["frontend", "--name="]],
    [["frontend", "--name", ""]],
  ])("%j needs a value", (argv) => {
    expect(messageOf(() => parseCreateArgs(argv))).toBe(
      "Option --name needs a value",
    );
  });
});
