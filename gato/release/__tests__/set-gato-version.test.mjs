import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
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
  "gatoOnly": ["gato/**", "kit/**"],
  "modules": {
    "core": { "version": "0.59.0" }
  }
}
`;

const gatoJsonAt060 = `{
  "version": "0.60.0",
  "repo": "https://github.com/webamigos/gatojs.git",
  "gatoFormat": 13,
  "gatoOnly": ["gato/**", "kit/**"],
  "modules": {
    "core": { "version": "0.59.0" }
  }
}
`;

const stubJson = `{
  "version": "0.59.0",
  "repo": "https://github.com/webamigos/gatojs.git",
  "kitFormat": 13,
  "kitOnly": [
    "**"
  ],
  "placeholderFiles": []
}
`;

const stubJsonAt060 = `{
  "version": "0.60.0",
  "repo": "https://github.com/webamigos/gatojs.git",
  "kitFormat": 13,
  "kitOnly": [
    "**"
  ],
  "placeholderFiles": []
}
`;

const stubWithoutVersion = `{
  "repo": "https://github.com/webamigos/gatojs.git",
  "kitFormat": 13
}
`;

describe("set-gato-version.mjs on a repository", () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "set-gato-version-"));
    mkdirSync(join(tempDir, "gato"));
    mkdirSync(join(tempDir, "kit"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  function writeFiles(gatoText, stubText) {
    writeFileSync(join(tempDir, "gato", "gato.json"), gatoText);
    writeFileSync(join(tempDir, "kit", "kit.json"), stubText);
  }

  function readFiles() {
    return {
      gato: readFileSync(join(tempDir, "gato", "gato.json"), "utf8"),
      stub: readFileSync(join(tempDir, "kit", "kit.json"), "utf8"),
    };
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

  it("setGatoVersion writes the version into gato/gato.json and kit/kit.json and leaves every other byte", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    writeFiles(gatoJson, stubJson);
    setGatoVersion("0.60.0", tempDir);
    assert.deepEqual(readFiles(), { gato: gatoJsonAt060, stub: stubJsonAt060 });
  });

  it("setGatoVersion rejects a kit/kit.json without a version, names that file and writes neither file", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    writeFiles(gatoJson, stubWithoutVersion);
    assert.throws(() => setGatoVersion("0.60.0", tempDir), {
      name: "Error",
      message: "kit/kit.json has no top-level version string",
    });
    assert.deepEqual(readFiles(), { gato: gatoJson, stub: stubWithoutVersion });
  });

  it("setGatoVersion rejects a gato/gato.json without a version, names that file and writes neither file", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    const gatoWithoutVersion = '{\n  "gatoFormat": 13\n}\n';
    writeFiles(gatoWithoutVersion, stubJson);
    assert.throws(() => setGatoVersion("0.60.0", tempDir), {
      name: "Error",
      message: "gato/gato.json has no top-level version string",
    });
    assert.deepEqual(readFiles(), { gato: gatoWithoutVersion, stub: stubJson });
  });

  it("setGatoVersion rejects an invalid version and writes neither file", async () => {
    const setGatoVersion = await loadSetGatoVersion();
    writeFiles(gatoJson, stubJson);
    assert.throws(() => setGatoVersion("v0.60.0", tempDir), {
      name: "Error",
      message: 'Invalid version: "v0.60.0"',
    });
    assert.deepEqual(readFiles(), { gato: gatoJson, stub: stubJson });
  });

  it("the CLI writes both files relative to the working directory and exits 0", () => {
    writeFiles(gatoJson, stubJson);
    const result = runCli(["0.60.0"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readFiles(), { gato: gatoJsonAt060, stub: stubJsonAt060 });
  });

  it("the CLI exits 1 naming kit/kit.json when the stub has no version and changes neither file", () => {
    writeFiles(gatoJson, stubWithoutVersion);
    const result = runCli(["0.60.0"]);
    assert.deepEqual(
      { status: result.status, stderr: result.stderr },
      { status: 1, stderr: "kit/kit.json has no top-level version string\n" },
    );
    assert.deepEqual(readFiles(), { gato: gatoJson, stub: stubWithoutVersion });
  });

  it("the CLI exits 1 with Invalid version for a v-prefixed version and changes neither file", () => {
    writeFiles(gatoJson, stubJson);
    const result = runCli(["v0.60.0"]);
    assert.deepEqual(
      { status: result.status, stderr: result.stderr },
      { status: 1, stderr: 'Invalid version: "v0.60.0"\n' },
    );
    assert.deepEqual(readFiles(), { gato: gatoJson, stub: stubJson });
  });

  it("the CLI without a version argument exits 1 and changes neither file", () => {
    writeFiles(gatoJson, stubJson);
    const result = runCli([]);
    assert.deepEqual(
      { status: result.status, stderr: result.stderr },
      { status: 1, stderr: "Invalid version: undefined\n" },
    );
    assert.deepEqual(readFiles(), { gato: gatoJson, stub: stubJson });
  });

  it("the CLI exits 1 when kit/kit.json is missing and leaves gato/gato.json unchanged", () => {
    writeFileSync(join(tempDir, "gato", "gato.json"), gatoJson);
    const result = runCli(["0.60.0"]);
    assert.equal(result.status, 1);
    assert.notEqual(result.stderr.trim(), "");
    assert.equal(
      readFileSync(join(tempDir, "gato", "gato.json"), "utf8"),
      gatoJson,
    );
  });
});
