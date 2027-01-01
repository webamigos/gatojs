import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { REGION_FILES } from "../../generate/targets.js";
import { contentHash, fileHash, stripRegions } from "../hash.js";
import { testConfig } from "./manifests.js";

const lineArbitrary = fc
  .string({ maxLength: 20 })
  .filter((line) => !/[\r\n]/.test(line) && !line.includes("wa:"));
const linesArbitrary = fc.array(lineArbitrary, { maxLength: 5 });
const outsideArbitrary = fc.array(lineArbitrary, { maxLength: 4 });

const withRegion = (before: string[], inner: string[], after: string[]) =>
  [
    ...before,
    "# wa:modules:start",
    ...inner,
    "# wa:modules:end",
    ...after,
    "",
  ].join("\n");

describe("stripRegions", () => {
  it("linia z koncem regionu bez znacznika startu nie otwiera regionu", () => {
    expect(stripRegions("x\nmiddle\nwa:undefined:end\ny")).toBe(
      "x\nmiddle\nwa:undefined:end\ny",
    );
  });

  it("koniec regionu przed startem nie domyka go", () => {
    expect(stripRegions("# wa:m:end\n# wa:m:start\nA\n")).toBe(
      "# wa:m:end\n# wa:m:start\nA\n",
    );
  }, 2000);

  it("region zamyka najblizszy koniec, takze bezposrednio po starcie", () => {
    expect(stripRegions("# wa:m:start\n# wa:m:end\nX\n# wa:m:end\n")).toBe(
      "# wa:m:start\n# wa:m:end\nX\n# wa:m:end\n",
    );
  }, 2000);

  it("dwa regiony: oba puste, znaczniki i tresc poza nimi bez zmian", () => {
    const content = [
      "head",
      "# wa:modules:start",
      "A=1",
      "B=2",
      "# wa:modules:end",
      "middle",
      "# wa:services:start",
      "  db:",
      "# wa:services:end",
      "tail",
      "",
    ].join("\n");
    expect(stripRegions(content)).toBe(
      [
        "head",
        "# wa:modules:start",
        "# wa:modules:end",
        "middle",
        "# wa:services:start",
        "# wa:services:end",
        "tail",
        "",
      ].join("\n"),
    );
  });

  it("region z komentarzem slash zostawia znaczniki", () => {
    expect(
      stripRegions(
        "a\n// wa:relations:start\nposts Post[]\n// wa:relations:end\nb\n",
      ),
    ).toBe("a\n// wa:relations:start\n// wa:relations:end\nb\n");
  });

  it("niezamkniety region nie wycina niczego", () => {
    const content = "a\n# wa:modules:start\nA=1\nclient-edit\n";
    expect(stripRegions(content)).toBe(content);
  });

  it("end innego regionu nie zamyka otwartego", () => {
    const content = "# wa:a:start\nX\n# wa:b:end\nY\n";
    expect(stripRegions(content)).toBe(content);
  });

  it("pusty region zostaje bez zmian", () => {
    const content = "# wa:modules:start\n# wa:modules:end\n";
    expect(stripRegions(content)).toBe(content);
  });

  it("tresc bez regionow zostaje bez zmian", () => {
    expect(stripRegions("a\nb\n")).toBe("a\nb\n");
  });

  test.prop([outsideArbitrary, linesArbitrary, outsideArbitrary])(
    "jest idempotentne",
    (before, inner, after) => {
      const once = stripRegions(withRegion(before, inner, after));
      expect(stripRegions(once)).toBe(once);
    },
  );

  test.prop([
    outsideArbitrary,
    linesArbitrary,
    linesArbitrary,
    outsideArbitrary,
  ])("wynik nie zalezy od tresci regionu", (before, innerA, innerB, after) => {
    expect(stripRegions(withRegion(before, innerA, after))).toBe(
      stripRegions(withRegion(before, innerB, after)),
    );
  });

  test.prop([outsideArbitrary, linesArbitrary, outsideArbitrary])(
    "zachowuje znaczniki i linie poza regionem",
    (before, inner, after) => {
      expect(stripRegions(withRegion(before, inner, after))).toBe(
        withRegion(before, [], after),
      );
    },
  );
});

describe("fileHash", () => {
  it("to 64 znaki hex, wartosc sha256 dla znanej tresci", () => {
    expect(fileHash("src/a.ts", Buffer.from("abc"), testConfig)).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("jest sha256 hex", () => {
    expect(fileHash("src/a.ts", Buffer.from("x"), testConfig)).toMatch(
      /^[0-9a-f]{64}$/,
    );
  });

  it("nie zalezy od tresci regionow", () => {
    const a = "x\n# wa:modules:start\nA=1\n# wa:modules:end\n";
    const b = "x\n# wa:modules:start\n# wa:modules:end\n";
    expect(fileHash(".env.example", Buffer.from(a), testConfig)).toBe(
      fileHash(".env.example", Buffer.from(b), testConfig),
    );
  });

  it("zmienia sie przy zmianie tresci poza regionem", () => {
    const a = "x\n# wa:modules:start\n# wa:modules:end\n";
    const b = "y\n# wa:modules:start\n# wa:modules:end\n";
    expect(fileHash(".env.example", Buffer.from(a), testConfig)).not.toBe(
      fileHash(".env.example", Buffer.from(b), testConfig),
    );
  });

  it("package.json i package-lock.json maja hash managed", () => {
    expect(fileHash("package.json", Buffer.from("{}"), testConfig)).toBe(
      "managed",
    );
    expect(fileHash("package-lock.json", Buffer.from("{}"), testConfig)).toBe(
      "managed",
    );
  });

  it("a file listed in seedFiles has the hash seed", () => {
    expect(
      fileHash("README.md", Buffer.from("# Acme\n"), {
        managedFiles: [],
        seedFiles: ["README.md"],
      }),
    ).toBe("seed");
  });

  it("a file listed in both managedFiles and seedFiles stays managed", () => {
    expect(
      fileHash("package.json", Buffer.from("{}"), {
        managedFiles: ["package.json"],
        seedFiles: ["package.json"],
      }),
    ).toBe("managed");
  });

  it("a file outside managedFiles and seedFiles has the sha256 of its content", () => {
    expect(
      fileHash("src/a.ts", Buffer.from("abc"), {
        managedFiles: ["package.json"],
        seedFiles: ["README.md"],
      }),
    ).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("seedFiles matches whole paths, not a file with the same name in a subdirectory", () => {
    expect(
      fileHash("docs/README.md", Buffer.from("abc"), {
        managedFiles: [],
        seedFiles: ["README.md"],
      }),
    ).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("zwykly plik nie dostaje managed", () => {
    expect(
      fileHash("src/package.json", Buffer.from("{}"), testConfig),
    ).not.toBe("managed");
  });

  test.prop([
    outsideArbitrary,
    linesArbitrary,
    linesArbitrary,
    outsideArbitrary,
  ])(
    "hash jest niezalezny od tresci regionu",
    (before, innerA, innerB, after) => {
      expect(
        fileHash(
          ".env.example",
          Buffer.from(withRegion(before, innerA, after)),
          testConfig,
        ),
      ).toBe(
        fileHash(
          ".env.example",
          Buffer.from(withRegion(before, innerB, after)),
          testConfig,
        ),
      );
    },
  );

  it("src/x.ts z markerami regionu hashuje surowe bajty", () => {
    const withA = Buffer.from("# wa:modules:start\nA\n# wa:modules:end\n");
    const withB = Buffer.from("# wa:modules:start\nB\n# wa:modules:end\n");
    expect(fileHash("src/x.ts", withA, testConfig)).toBe(
      "1a8c87f3752bbbd3be07ece581d6975d71664db66f9bce542b9acd6aa1c06ae6",
    );
    expect(fileHash("src/x.ts", withB, testConfig)).not.toBe(
      fileHash("src/x.ts", withA, testConfig),
    );
  });

  it("plik regionow z niezamknietym regionem reaguje na zmiane po starcie", () => {
    const a = Buffer.from("a\n# wa:modules:start\nA=1\nclient-edit\n");
    const b = Buffer.from("a\n# wa:modules:start\nA=1\nclient-edit2\n");
    expect(fileHash(".env.example", a, testConfig)).toBe(
      "1e5d5064adc43899314b6d75628595615591aa9017f71962e32567a1ab9659ea",
    );
    expect(fileHash(".env.example", b, testConfig)).toBe(
      "d55506a627919e487a8b65ba2abbad168470e034a7a8e9f377decc56855f866b",
    );
  });

  it("zamkniety region w pliku regionow hashuje wersje bez ciala", () => {
    const content = Buffer.from("a\n# wa:modules:start\nX\n# wa:modules:end\n");
    expect(fileHash(".env.example", content, testConfig)).toBe(
      "b6cb974d5bdb89771ea4ce7a5344f87f18e764d2b33cbcefc577aadf8b4aeb96",
    );
  });

  it("bufory rozniace sie bajtem niepoprawnym w UTF-8 maja rozne hashe", () => {
    expect(
      fileHash("src/a.bin", Buffer.from([0xff, 0x01]), testConfig),
    ).not.toBe(fileHash("src/a.bin", Buffer.from([0xfe, 0x01]), testConfig));
  });

  it("plik binarny hashuje surowe bajty", () => {
    expect(
      fileHash(
        "src/a.bin",
        Buffer.from([0xff, 0xfe, 0x00, 0x89, 0x50, 0x4e, 0x47]),
        testConfig,
      ),
    ).toBe("6a6e6599d88a9a8c7831b7de8a5451e9a2ccab385dafe8dfcf0a2db44894128c");
  });

  it("REGION_FILES is exactly the ten generator region files in code point order", () => {
    expect(REGION_FILES).toEqual([
      ".env.example",
      ".env.selfhost.example",
      ".github/workflows/ci.yml",
      ".github/workflows/mutation.yml",
      "Dockerfile",
      "docker-compose.selfhost.yml",
      "docker-compose.yml",
      "docker/worker.Dockerfile",
      "prisma/schema/auth.prisma",
      "prisma/schema/organizations.prisma",
    ]);
  });

  it("docker-compose.selfhost.yml: the hash ignores the services region content", () => {
    const wrap = (inner: string): Buffer =>
      Buffer.from(
        `services:\n  app:\n    image: x\n  # wa:services:start\n${inner}  # wa:services:end\n`,
      );
    expect(
      fileHash(
        "docker-compose.selfhost.yml",
        wrap("  minio:\n    image: y\n"),
        testConfig,
      ),
    ).toBe(fileHash("docker-compose.selfhost.yml", wrap(""), testConfig));
  });

  it(".env.selfhost.example: the hash ignores the modules region content", () => {
    const wrap = (inner: string): Buffer =>
      Buffer.from(
        `NODE_ENV=production\n# wa:modules:start\n${inner}# wa:modules:end\n`,
      );
    expect(
      fileHash(
        ".env.selfhost.example",
        wrap("# uploads\nS3_BUCKET=x\n"),
        testConfig,
      ),
    ).toBe(fileHash(".env.selfhost.example", wrap(""), testConfig));
  });

  it("ci.yml: hash nie zalezy od tresci regionu ci-integration", () => {
    const wrap = (inner: string): Buffer =>
      Buffer.from(
        `jobs:\n  integration:\n    steps:\n      # wa:ci-integration:start\n${inner}      # wa:ci-integration:end\n      - run: x\n`,
      );
    expect(
      fileHash(
        ".github/workflows/ci.yml",
        wrap("      - run: a\n"),
        testConfig,
      ),
    ).toBe(fileHash(".github/workflows/ci.yml", wrap(""), testConfig));
  });

  it("REGION_FILES zawiera mutation.yml", () => {
    expect(REGION_FILES).toContain(".github/workflows/mutation.yml");
  });

  it("mutation.yml: hash nie zalezy od tresci regionu ci-integration", () => {
    const wrap = (inner: string): Buffer =>
      Buffer.from(
        `jobs:\n  mutation:\n    steps:\n      # wa:ci-integration:start\n${inner}      # wa:ci-integration:end\n      - run: stryker\n`,
      );
    expect(
      fileHash(
        ".github/workflows/mutation.yml",
        wrap(
          "      - name: Start MinIO\n        run: docker compose up -d minio\n",
        ),
        testConfig,
      ),
    ).toBe(fileHash(".github/workflows/mutation.yml", wrap(""), testConfig));
  });

  it("mutation.yml: hash to sha256 wersji bez ciala regionu", () => {
    const content = Buffer.from(
      "a\n      # wa:ci-integration:start\n      - run: x\n      # wa:ci-integration:end\n",
    );
    expect(
      fileHash(".github/workflows/mutation.yml", content, testConfig),
    ).toBe("d6639237424ff122f7d22d7d36b185a769f4f82bb1a82d939bc0192d404ea361");
  });

  it("mutation.yml: hash zmienia sie przy zmianie tresci poza regionem", () => {
    const a = Buffer.from(
      "a\n      # wa:ci-integration:start\n      # wa:ci-integration:end\n",
    );
    const b = Buffer.from(
      "b\n      # wa:ci-integration:start\n      # wa:ci-integration:end\n",
    );
    expect(fileHash(".github/workflows/mutation.yml", a, testConfig)).not.toBe(
      fileHash(".github/workflows/mutation.yml", b, testConfig),
    );
  });
});

describe("contentHash of a schema file", () => {
  const withLines = (alpha: string, gamma: string): Buffer =>
    Buffer.from(
      `model Alpha {\n  id String @id\n  // gato:relations:start\n${alpha}  // gato:relations:end\n}\n\nmodel Gamma {\n  // gato:relations:start\n${gamma}  // gato:relations:end\n}\n`,
    );

  it.each([
    ["empty regions", "", ""],
    ["lines in the first region", "  betas Beta[]\n", ""],
    ["lines in both regions", "  betas Beta[]\n", "  deals Deal[]\n"],
  ])("is the same with %s", (_case, alpha, gamma) => {
    expect(contentHash("prisma/schema/a.prisma", withLines(alpha, gamma))).toBe(
      "cb3528fb5ddcb729ee94af1d2d9e110835623a9c34fb92338149d88f12739249",
    );
  });

  it("counts a change outside of the region", () => {
    expect(
      contentHash(
        "prisma/schema/a.prisma",
        Buffer.from(`${withLines("", "").toString()}// mine\n`),
      ),
    ).not.toBe(
      "cb3528fb5ddcb729ee94af1d2d9e110835623a9c34fb92338149d88f12739249",
    );
  });

  it("of a file without a region is the hash of its bytes", () => {
    expect(
      contentHash(
        "prisma/schema/a.prisma",
        Buffer.from("model Alpha {\r\n  id String @id\r\n}\r\n"),
      ),
    ).toBe("2d6eb93035e9653dcc7994a49ad31c5d6b2ac92d6a1db015f6dee9273403c248");
  });
});
