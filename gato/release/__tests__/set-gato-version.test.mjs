import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(
  new URL("../set-gato-version.mjs", import.meta.url),
);

async function loadSetKitVersion() {
  const module = await import(scriptPath);
  return module.setKitVersion;
}

const kitJson = `{
  "version": "0.1.0",
  "repo": "https://github.com/webamigos/wa-kit.git",
  "kitOnly": ["kit/**", "docs/**"],
  "placeholders": {
    "projectName": "Gato Project"
  },
  "managedFiles": ["package.json", "package-lock.json"]
}
`;

const kitJsonAt020 = `{
  "version": "0.2.0",
  "repo": "https://github.com/webamigos/wa-kit.git",
  "kitOnly": ["kit/**", "docs/**"],
  "placeholders": {
    "projectName": "Gato Project"
  },
  "managedFiles": ["package.json", "package-lock.json"]
}
`;

describe("setKitVersion", () => {
  it("podmienia wersję najwyższego poziomu i zostawia resztę pliku bajt w bajt, z tablicami inline i końcowym znakiem nowej linii", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.equal(setKitVersion(kitJson, "0.2.0"), kitJsonAt020);
  });

  it("nie zmienia zagnieżdżonego klucza version, gdy stoi przed wersją najwyższego poziomu", async () => {
    const setKitVersion = await loadSetKitVersion();
    const input = `{
  "nested": {
    "version": "0.1.0"
  },
  "version": "0.1.0",
  "list": ["version", "0.1.0"]
}
`;
    const expected = `{
  "nested": {
    "version": "0.1.0"
  },
  "version": "1.0.0",
  "list": ["version", "0.1.0"]
}
`;
    assert.equal(setKitVersion(input, "1.0.0"), expected);
  });

  it("nie zmienia zagnieżdżonego klucza version, gdy stoi po wersji najwyższego poziomu", async () => {
    const setKitVersion = await loadSetKitVersion();
    const input = `{
  "version": "0.1.0",
  "nested": {
    "version": "0.1.0"
  }
}
`;
    const expected = `{
  "version": "0.3.1",
  "nested": {
    "version": "0.1.0"
  }
}
`;
    assert.equal(setKitVersion(input, "0.3.1"), expected);
  });

  it('nie myli klucza version z kluczem o podobnej nazwie ani z wartością "version"', async () => {
    const setKitVersion = await loadSetKitVersion();
    const input = `{
  "versionNote": "0.1.0",
  "label": "version",
  "version": "0.1.0"
}
`;
    const expected = `{
  "versionNote": "0.1.0",
  "label": "version",
  "version": "2.0.0"
}
`;
    assert.equal(setKitVersion(input, "2.0.0"), expected);
  });

  it("zachowuje zapis bez spacji w jednej linii", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.equal(
      setKitVersion(
        '{"version":"0.1.0","nested":{"version":"0.1.0"}}',
        "0.2.0",
      ),
      '{"version":"0.2.0","nested":{"version":"0.1.0"}}',
    );
  });

  it("przyjmuje wersję z prereleasem", async () => {
    const setKitVersion = await loadSetKitVersion();
    const result = setKitVersion(kitJson, "1.0.0-beta.1");
    assert.equal(result.split("\n")[1], '  "version": "1.0.0-beta.1",');
    assert.equal(JSON.parse(result).version, "1.0.0-beta.1");
  });

  it("przyjmuje wersję z metadanymi builda", async () => {
    const setKitVersion = await loadSetKitVersion();
    const result = setKitVersion(kitJson, "1.2.3+build.5");
    assert.equal(result.split("\n")[1], '  "version": "1.2.3+build.5",');
    assert.equal(JSON.parse(result).version, "1.2.3+build.5");
  });

  it("przyjmuje wielocyfrowe składniki wersji", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.equal(
      JSON.parse(setKitVersion(kitJson, "10.20.30")).version,
      "10.20.30",
    );
  });

  it("zwraca identyczny tekst, gdy wersja się nie zmienia", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.equal(setKitVersion(kitJson, "0.1.0"), kitJson);
  });

  it("drugie wywołanie na wyniku pierwszego daje plik z drugą wersją", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.equal(
      setKitVersion(setKitVersion(kitJson, "9.9.9"), "0.2.0"),
      kitJsonAt020,
    );
  });

  for (const invalid of [
    "v0.2.0",
    "0.2",
    "",
    "0.2.0 ",
    " 0.2.0",
    "0.2.0\n",
    "01.2.3",
    "0.02.0",
    "0.2.0.1",
    "0.2.0-",
    "latest",
    '0.2.0", "x": "y',
    "$&",
  ]) {
    it(`odrzuca niepoprawną wersję ${JSON.stringify(invalid)} błędem Invalid version`, async () => {
      const setKitVersion = await loadSetKitVersion();
      assert.throws(() => setKitVersion(kitJson, invalid), {
        name: "Error",
        message: /Invalid version/,
      });
    });
  }

  it("odrzuca wersję, która nie jest napisem", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.throws(() => setKitVersion(kitJson, undefined), /Invalid version/);
  });

  it("rzuca no top-level version, gdy wersja jest tylko w zagnieżdżonym obiekcie", async () => {
    const setKitVersion = await loadSetKitVersion();
    const input = `{
  "nested": {
    "version": "0.1.0"
  }
}
`;
    assert.throws(() => setKitVersion(input, "0.2.0"), {
      name: "Error",
      message: /no top-level version/,
    });
  });

  it("rzuca no top-level version, gdy wersja najwyższego poziomu jest liczbą", async () => {
    const setKitVersion = await loadSetKitVersion();
    const input = `{
  "version": 1,
  "nested": {
    "version": "0.1.0"
  }
}
`;
    assert.throws(() => setKitVersion(input, "0.2.0"), /no top-level version/);
  });

  it("rzuca no top-level version, gdy w obiekcie nie ma klucza version", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.throws(
      () => setKitVersion('{\n  "repo": "x"\n}\n', "0.2.0"),
      /no top-level version/,
    );
  });

  it("rzuca błąd dla tekstu, który nie jest poprawnym JSON", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.throws(() => setKitVersion('{\n  "version": "0.1.0",\n', "0.2.0"));
  });

  it("rzuca błąd dla fragmentu z kluczem version, który nie jest dokumentem JSON", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.throws(() => setKitVersion('"version": "0.1.0"', "0.2.0"));
  });

  it("rzuca błąd, gdy dokument JSON jest tablicą, a nie obiektem", async () => {
    const setKitVersion = await loadSetKitVersion();
    assert.throws(() => setKitVersion('[{"version": "0.1.0"}]', "0.2.0"));
  });
});

const gatoJson = `{
  "version": "0.59.0",
  "repo": "https://github.com/webamigos/gatojs.git",
  "gatoFormat": 13,
  "gatoOnly": ["gato/**"],
  "modules": {
    "core": { "version": "0.59.0" }
  }
}
`;

const gatoJsonAt060 = `{
  "version": "0.60.0",
  "repo": "https://github.com/webamigos/gatojs.git",
  "gatoFormat": 13,
  "gatoOnly": ["gato/**"],
  "modules": {
    "core": { "version": "0.59.0" }
  }
}
`;

describe("set-gato-version.mjs on a repository", () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "set-gato-version-"));
    mkdirSync(join(tempDir, "gato"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  function writeGato(gatoText) {
    writeFileSync(join(tempDir, "gato", "gato.json"), gatoText);
  }

  function readGato() {
    return readFileSync(join(tempDir, "gato", "gato.json"), "utf8");
  }

  function runCli(args) {
    return spawnSync(process.execPath, [scriptPath, ...args], {
      cwd: tempDir,
      encoding: "utf8",
    });
  }

  async function loadSetGatoVersion() {
    const module = await import(scriptPath);
    return module.setGatoVersion;
  }

  it("setGatoVersion writes the version into gato/gato.json only and leaves every other byte", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    writeGato(gatoJson);
    setGatoVersion("0.60.0", tempDir);
    assert.equal(readGato(), gatoJsonAt060);
    assert.equal(existsSync(join(tempDir, "kit")), false);
  });

  it("setGatoVersion rejects a gato/gato.json without a version, names that file and leaves it unchanged", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    const gatoWithoutVersion = '{\n  "gatoFormat": 13\n}\n';
    writeGato(gatoWithoutVersion);
    assert.throws(() => setGatoVersion("0.60.0", tempDir), {
      name: "Error",
      message: "gato/gato.json has no top-level version string",
    });
    assert.equal(readGato(), gatoWithoutVersion);
  });

  it("setGatoVersion rejects an invalid version and leaves gato/gato.json unchanged", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    writeGato(gatoJson);
    assert.throws(() => setGatoVersion("v0.60.0", tempDir), {
      name: "Error",
      message: 'Invalid version: "v0.60.0"',
    });
    assert.equal(readGato(), gatoJson);
  });

  it("the CLI writes gato/gato.json relative to the working directory and exits 0 without a kit directory", () => {
    writeGato(gatoJson);
    const result = runCli(["0.60.0"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readGato(), gatoJsonAt060);
  });

  it("the CLI exits 1 with Invalid version for a v-prefixed version and changes nothing", () => {
    writeGato(gatoJson);
    const result = runCli(["v0.60.0"]);
    assert.deepEqual(
      { status: result.status, stderr: result.stderr },
      { status: 1, stderr: 'Invalid version: "v0.60.0"\n' },
    );
    assert.equal(readGato(), gatoJson);
  });

  it("the CLI without a version argument exits 1 and changes nothing", () => {
    writeGato(gatoJson);
    const result = runCli([]);
    assert.deepEqual(
      { status: result.status, stderr: result.stderr },
      { status: 1, stderr: "Invalid version: undefined\n" },
    );
    assert.equal(readGato(), gatoJson);
  });
});

const breakingChanges = `[
  {
    "release": "0.148.0",
    "module": "storage",
    "change": "A changed.",
    "action": "Do B."
  },
  {
    "release": "next",
    "module": "core",
    "change": "next",
    "action": "Write \\"release\\": \\"next\\" — once."
  },
  { "action": "Do next.", "module": "next",   "release": "next", "change": "C" }
]

`;

const breakingChangesAt0150 = `[
  {
    "release": "0.148.0",
    "module": "storage",
    "change": "A changed.",
    "action": "Do B."
  },
  {
    "release": "0.150.0",
    "module": "core",
    "change": "next",
    "action": "Write \\"release\\": \\"next\\" — once."
  },
  { "action": "Do next.", "module": "next",   "release": "0.150.0", "change": "C" }
]

`;

const gatoJsonAt0150 = `{
  "version": "0.150.0",
  "repo": "https://github.com/webamigos/gatojs.git",
  "gatoFormat": 13,
  "gatoOnly": ["gato/**"],
  "modules": {
    "core": { "version": "0.59.0" }
  }
}
`;

describe("set-gato-version.mjs with gato/breaking-changes.json", () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "set-gato-version-breaking-"));
    mkdirSync(join(tempDir, "gato"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  function write(name, text) {
    writeFileSync(join(tempDir, "gato", name), text);
  }

  function read(name) {
    return readFileSync(join(tempDir, "gato", name), "utf8");
  }

  function runCli(args) {
    return spawnSync(process.execPath, [scriptPath, ...args], {
      cwd: tempDir,
      encoding: "utf8",
      timeout: 5_000,
    });
  }

  it("writes the number into every unreleased entry and leaves every other byte", () => {
    write("gato.json", gatoJson);
    write("breaking-changes.json", breakingChanges);

    const result = runCli(["0.150.0"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(read("breaking-changes.json"), breakingChangesAt0150);
    assert.equal(read("gato.json"), gatoJsonAt0150);
  });

  it("writes the number also into an entry without spaces", () => {
    write("gato.json", gatoJson);
    write(
      "breaking-changes.json",
      '[{"release":"next","module":"core","change":"next","action":"B"}]',
    );

    const result = runCli(["0.150.0"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      read("breaking-changes.json"),
      '[{"release":"0.150.0","module":"core","change":"next","action":"B"}]',
    );
  });

  it("leaves the file as it is when every entry has a number", () => {
    write("gato.json", gatoJson);
    write("breaking-changes.json", breakingChangesAt0150);

    const result = runCli(["0.151.0"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(read("breaking-changes.json"), breakingChangesAt0150);
    assert.equal(JSON.parse(read("gato.json")).version, "0.151.0");
  });

  it("changes only gato/gato.json when the file does not exist, and does not create it", () => {
    write("gato.json", gatoJson);

    const result = runCli(["0.150.0"]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(read("gato.json"), gatoJsonAt0150);
    assert.equal(
      existsSync(join(tempDir, "gato", "breaking-changes.json")),
      false,
    );
  });

  for (const args of [["v0.150.0"], ["next"], []]) {
    it(`changes neither file for the arguments ${JSON.stringify(args)}`, () => {
      write("gato.json", gatoJson);
      write("breaking-changes.json", breakingChanges);

      const result = runCli(args);

      assert.equal(result.status, 1);
      assert.match(result.stderr, /^Invalid version: /);
      assert.equal(read("gato.json"), gatoJson);
      assert.equal(read("breaking-changes.json"), breakingChanges);
    });
  }

  it("changes neither file when gato/gato.json has no version", () => {
    write("gato.json", '{ "gatoFormat": 13 }');
    write("breaking-changes.json", breakingChanges);

    const result = runCli(["0.150.0"]);

    assert.equal(result.status, 1);
    assert.equal(read("gato.json"), '{ "gatoFormat": 13 }');
    assert.equal(read("breaking-changes.json"), breakingChanges);
  });

  it("numbers an entry that follows a text with an escaped quote, and ends", () => {
    write("gato.json", gatoJson);
    write(
      "breaking-changes.json",
      String.raw`[
  { "release": "0.148.0", "module": "core", "change": "Say \" once.", "action": "End with \\" },
  { "release": "next", "module": "core", "change": "C", "action": "D" }
]
`,
    );

    const result = runCli(["0.150.0"]);

    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      read("breaking-changes.json"),
      String.raw`[
  { "release": "0.148.0", "module": "core", "change": "Say \" once.", "action": "End with \\" },
  { "release": "0.150.0", "module": "core", "change": "C", "action": "D" }
]
`,
    );
  });

  it("numbers only a release that is a text, and ends", () => {
    write("gato.json", gatoJson);
    write(
      "breaking-changes.json",
      '[{ "module": "core", "release": 1 }, { "release": null, "module": "next" }, { "release": "next" }]',
    );

    const result = runCli(["0.150.0"]);

    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      read("breaking-changes.json"),
      '[{ "module": "core", "release": 1 }, { "release": null, "module": "next" }, { "release": "0.150.0" }]',
    );
  });

  it("changes neither file when gato/breaking-changes.json is not a list", () => {
    const notAList = '{ "entries": { "release": "next" } }';
    write("gato.json", gatoJson);
    write("breaking-changes.json", notAList);

    const result = runCli(["0.150.0"]);

    assert.deepEqual(
      { status: result.status, stderr: result.stderr },
      { status: 1, stderr: "gato/breaking-changes.json must be a list\n" },
    );
    assert.equal(read("gato.json"), gatoJson);
    assert.equal(read("breaking-changes.json"), notAList);
  });
});
