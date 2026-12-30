import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addDependencies,
  applyModuleScripts,
  dependencyConflicts,
  projectPackageJson,
  removeDependencies,
  removeModuleScripts,
  stripUninstalledModuleScripts,
  withCliDependency,
  withoutRepositoryScripts,
} from "../package-json.js";
import { manifestOf } from "./manifests.js";

const names = { name: "Acme Shop", slug: "acme-shop", snake: "acme_shop" };

describe("projectPackageJson", () => {
  const kitPackageJson = JSON.stringify({
    name: "wa-kit",
    version: "9.9.9",
    scripts: { dev: "next dev" },
    dependencies: {
      next: "^16.0.0",
      "left-pad": "^1.3.0",
      "kit-only": "1.0.0",
    },
    devDependencies: { vitest: "^4.0.0", "dev-only": "1.0.0" },
  });

  it("sklada zaleznosci z manifestow, nazwe i wersje projektu", () => {
    const out = projectPackageJson(
      kitPackageJson,
      [
        manifestOf("core", { dependencies: { next: "^16.0.0" } }),
        manifestOf("demo", { dependencies: { "left-pad": "^1.3.0" } }),
      ],
      names,
    );
    expect(out).toBe(
      `${JSON.stringify(
        {
          name: "acme-shop",
          version: "0.1.0",
          scripts: { dev: "next dev" },
          dependencies: { "left-pad": "^1.3.0", next: "^16.0.0" },
          devDependencies: {},
        },
        null,
        2,
      )}\n`,
    );
  });

  it("klucze zaleznosci sa posortowane", () => {
    const out = JSON.parse(
      projectPackageJson(
        kitPackageJson,
        [
          manifestOf("core", { dependencies: { next: "^16.0.0" } }),
          manifestOf("demo", { dependencies: { "left-pad": "^1.3.0" } }),
        ],
        names,
      ),
    );
    expect(Object.keys(out.dependencies)).toEqual(["left-pad", "next"]);
  });

  it("devDependencies z manifestow sa sumowane i sortowane, bez zaleznosci spoza manifestow", () => {
    const out = JSON.parse(
      projectPackageJson(
        kitPackageJson,
        [
          manifestOf("core", { devDependencies: { vitest: "^4.0.0" } }),
          manifestOf("demo", { devDependencies: { aaa: "1.0.0" } }),
        ],
        names,
      ),
    );
    expect(Object.keys(out.devDependencies)).toEqual(["aaa", "vitest"]);
    expect(out.devDependencies).toEqual({ aaa: "1.0.0", vitest: "^4.0.0" });
  });

  it("brak zaleznosci dev w manifestach daje pusty obiekt", () => {
    const out = JSON.parse(
      projectPackageJson(kitPackageJson, [manifestOf("core")], names),
    );
    expect(out.devDependencies).toEqual({});
    expect(out.dependencies).toEqual({});
  });

  it("konczy sie nowa linia i uzywa wciecia 2", () => {
    const out = projectPackageJson(kitPackageJson, [manifestOf("core")], names);
    expect(out.endsWith("}\n")).toBe(true);
    expect(out).toContain('\n  "name": "acme-shop",');
  });

  it("adds the scripts a manifest declares next to the kit scripts", () => {
    const out = JSON.parse(
      projectPackageJson(
        kitPackageJson,
        [
          manifestOf("core"),
          manifestOf("jobs", {
            scripts: {
              "worker:build": "tsx worker/build.ts",
              "worker:start": "node .worker/worker.mjs",
            },
          }),
        ],
        names,
      ),
    );
    expect(out.scripts).toEqual({
      dev: "next dev",
      "worker:build": "tsx worker/build.ts",
      "worker:start": "node .worker/worker.mjs",
    });
  });

  it("composes verify:modules from the manifests that declare verify", () => {
    const out = JSON.parse(
      projectPackageJson(
        kitPackageJson,
        [
          manifestOf("core"),
          manifestOf("jobs", { verify: "npm run worker:check" }),
        ],
        names,
      ),
    );
    expect(out.scripts).toEqual({
      dev: "next dev",
      "verify:modules": "npm run worker:check",
    });
  });

  it("leaves the kit scripts alone when no manifest declares scripts or verify", () => {
    const out = JSON.parse(
      projectPackageJson(kitPackageJson, [manifestOf("core")], names),
    );
    expect(out.scripts).toEqual({ dev: "next dev" });
  });
});

describe("addDependencies", () => {
  it("dopisuje brakujace zaleznosci i sortuje klucze", () => {
    const pkg = JSON.stringify({ dependencies: { zod: "^4.3.6" } });
    const out = JSON.parse(
      addDependencies(
        pkg,
        manifestOf("demo", { dependencies: { "left-pad": "^1.3.0" } }),
      ),
    );
    expect(out.dependencies).toEqual({ "left-pad": "^1.3.0", zod: "^4.3.6" });
    expect(Object.keys(out.dependencies)).toEqual(["left-pad", "zod"]);
  });

  it("zaleznosc podbita w projekcie zostaje w wersji projektu", () => {
    const pkg = JSON.stringify({ dependencies: { zod: "^4.4.0" } });
    const out = JSON.parse(
      addDependencies(
        pkg,
        manifestOf("demo", { dependencies: { zod: "^4.3.6" } }),
      ),
    );
    expect(out.dependencies).toEqual({ zod: "^4.4.0" });
  });

  it("dopisuje devDependencies bez nadpisywania wersji projektu", () => {
    const pkg = JSON.stringify({
      name: "p",
      devDependencies: { vitest: "^5.0.0" },
    });
    const out = JSON.parse(
      addDependencies(
        pkg,
        manifestOf("demo", {
          devDependencies: { vitest: "^4.0.0", tsx: "^4.0.0" },
        }),
      ),
    );
    expect(out.devDependencies).toEqual({ tsx: "^4.0.0", vitest: "^5.0.0" });
    expect(out.name).toBe("p");
  });

  it("wynik ma wciecie 2 i koncowa nowa linie", () => {
    const out = addDependencies(
      JSON.stringify({ dependencies: {} }),
      manifestOf("demo", { dependencies: { a: "1.0.0" } }),
    );
    expect(out).toBe('{\n  "dependencies": {\n    "a": "1.0.0"\n  }\n}\n');
  });

  it("tworzy sekcje dependencies, gdy projekt jej nie ma", () => {
    const out = JSON.parse(
      addDependencies(
        "{}",
        manifestOf("demo", { dependencies: { a: "1.0.0" } }),
      ),
    );
    expect(out.dependencies).toEqual({ a: "1.0.0" });
  });
});

describe("removeDependencies", () => {
  it("zostawia zaleznosci wspoldzielone i reczne", () => {
    const pkg = JSON.stringify({
      dependencies: { "left-pad": "^1.3.0", zod: "^4.3.6", own: "1.0.0" },
    });
    const out = JSON.parse(
      removeDependencies(
        pkg,
        manifestOf("demo", {
          dependencies: { "left-pad": "^1.3.0", zod: "^4.3.6" },
        }),
        [manifestOf("core", { dependencies: { zod: "^4.3.6" } })],
      ),
    );
    expect(out.dependencies).toEqual({ own: "1.0.0", zod: "^4.3.6" });
  });

  it("nie usuwa zaleznosci spoza removed", () => {
    const pkg = JSON.stringify({
      dependencies: { a: "1.0.0", b: "1.0.0", c: "1.0.0" },
    });
    const out = JSON.parse(
      removeDependencies(
        pkg,
        manifestOf("demo", { dependencies: { a: "1.0.0" } }),
        [],
      ),
    );
    expect(out.dependencies).toEqual({ b: "1.0.0", c: "1.0.0" });
  });

  it("usuwa devDependencies removed, ktorych nie deklaruje remaining", () => {
    const pkg = JSON.stringify({
      devDependencies: { tsx: "^4.0.0", vitest: "^4.0.0", own: "1.0.0" },
    });
    const out = JSON.parse(
      removeDependencies(
        pkg,
        manifestOf("demo", {
          devDependencies: { tsx: "^4.0.0", vitest: "^4.0.0" },
        }),
        [manifestOf("core", { devDependencies: { vitest: "^4.0.0" } })],
      ),
    );
    expect(out.devDependencies).toEqual({ own: "1.0.0", vitest: "^4.0.0" });
  });

  it("zaleznosc wspoldzielona przez dowolny z remaining zostaje", () => {
    const pkg = JSON.stringify({ dependencies: { a: "1.0.0", b: "1.0.0" } });
    const out = JSON.parse(
      removeDependencies(
        pkg,
        manifestOf("demo", { dependencies: { a: "1.0.0", b: "1.0.0" } }),
        [
          manifestOf("core"),
          manifestOf("x", { dependencies: { a: "1.0.0" } }),
          manifestOf("y", { dependencies: { b: "1.0.0" } }),
        ],
      ),
    );
    expect(out.dependencies).toEqual({ a: "1.0.0", b: "1.0.0" });
  });

  it("wynik ma wciecie 2 i koncowa nowa linie", () => {
    const out = removeDependencies(
      JSON.stringify({ name: "p", dependencies: { a: "1.0.0", b: "1.0.0" } }),
      manifestOf("demo", { dependencies: { a: "1.0.0" } }),
      [],
    );
    expect(out).toBe(
      '{\n  "name": "p",\n  "dependencies": {\n    "b": "1.0.0"\n  }\n}\n',
    );
  });
});

describe("dependencyConflicts", () => {
  it("zwraca zależność z inną wersją w tej samej sekcji", () => {
    const pkg = JSON.stringify({ dependencies: { zod: "^3" } });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", { dependencies: { zod: "^4" } }),
      ),
    ).toEqual([
      { section: "dependencies", name: "zod", project: "^3", module: "^4" },
    ]);
  });

  it("zwraca konflikt w devDependencies z nazwą sekcji", () => {
    const pkg = JSON.stringify({ devDependencies: { tsx: "^3.0.0" } });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", { devDependencies: { tsx: "^4.0.0" } }),
      ),
    ).toEqual([
      {
        section: "devDependencies",
        name: "tsx",
        project: "^3.0.0",
        module: "^4.0.0",
      },
    ]);
  });

  it("ta sama wersja nie jest konfliktem", () => {
    const pkg = JSON.stringify({
      dependencies: { zod: "^4" },
      devDependencies: { tsx: "^4.0.0" },
    });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", {
          dependencies: { zod: "^4" },
          devDependencies: { tsx: "^4.0.0" },
        }),
      ),
    ).toEqual([]);
  });

  it("zależność nieobecna w projekcie nie jest konfliktem", () => {
    const pkg = JSON.stringify({ dependencies: { next: "^16.0.0" } });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", { dependencies: { zod: "^4" } }),
      ),
    ).toEqual([]);
  });

  it("projekt bez sekcji nie ma konfliktów", () => {
    expect(
      dependencyConflicts(
        "{}",
        manifestOf("demo", {
          dependencies: { zod: "^4" },
          devDependencies: { tsx: "^4.0.0" },
        }),
      ),
    ).toEqual([]);
  });

  it("zależność w innej sekcji projektu nie jest konfliktem", () => {
    const pkg = JSON.stringify({
      dependencies: { tsx: "^3.0.0" },
      devDependencies: { zod: "^3" },
    });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", {
          dependencies: { zod: "^4" },
          devDependencies: { tsx: "^4.0.0" },
        }),
      ),
    ).toEqual([]);
  });

  it("manifest bez zależności daje pustą listę", () => {
    const pkg = JSON.stringify({
      dependencies: { zod: "^3" },
      devDependencies: { tsx: "^3.0.0" },
    });
    expect(dependencyConflicts(pkg, manifestOf("demo"))).toEqual([]);
  });

  it("sortuje po sekcji, potem po nazwie", () => {
    const pkg = JSON.stringify({
      dependencies: { zeta: "1.0.0", alpha: "1.0.0", mid: "1.0.0" },
      devDependencies: { aaa: "1.0.0", bbb: "1.0.0" },
    });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", {
          dependencies: { mid: "2.0.0", zeta: "2.0.0", alpha: "2.0.0" },
          devDependencies: { bbb: "2.0.0", aaa: "2.0.0" },
        }),
      ),
    ).toEqual([
      {
        section: "dependencies",
        name: "alpha",
        project: "1.0.0",
        module: "2.0.0",
      },
      {
        section: "dependencies",
        name: "mid",
        project: "1.0.0",
        module: "2.0.0",
      },
      {
        section: "dependencies",
        name: "zeta",
        project: "1.0.0",
        module: "2.0.0",
      },
      {
        section: "devDependencies",
        name: "aaa",
        project: "1.0.0",
        module: "2.0.0",
      },
      {
        section: "devDependencies",
        name: "bbb",
        project: "1.0.0",
        module: "2.0.0",
      },
    ]);
  });

  it("zwraca tylko zależności z różną wersją, pomija zgodne", () => {
    const pkg = JSON.stringify({
      dependencies: { a: "1.0.0", b: "1.0.0", c: "1.0.0" },
    });
    expect(
      dependencyConflicts(
        pkg,
        manifestOf("demo", {
          dependencies: { a: "1.0.0", b: "2.0.0", c: "1.0.0" },
        }),
      ),
    ).toEqual([
      { section: "dependencies", name: "b", project: "1.0.0", module: "2.0.0" },
    ]);
  });

  test.prop([
    fc.dictionary(
      fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/),
      fc.stringMatching(/^[0-9]\.[0-9]\.[0-9]$/),
      { maxKeys: 8 },
    ),
    fc.dictionary(
      fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/),
      fc.stringMatching(/^[0-9]\.[0-9]\.[0-9]$/),
      { maxKeys: 8 },
    ),
  ])(
    "identyczne zależności projektu i modułu nie dają konfliktów",
    (deps, devDeps) => {
      const pkg = JSON.stringify({
        dependencies: deps,
        devDependencies: devDeps,
      });
      expect(
        dependencyConflicts(
          pkg,
          manifestOf("demo", { dependencies: deps, devDependencies: devDeps }),
        ),
      ).toEqual([]);
    },
  );
});

describe("withCliDependency", () => {
  it("null returns the input byte for byte, even when it is not formatted", () => {
    const input =
      '{"name":"acme",  "devDependencies":{"zod":"^4","eslint":"^9"}}';
    expect(withCliDependency(input, null)).toBe(input);
  });

  it("null keeps a formatted file with its trailing newline untouched", () => {
    const input = '{\n    "name": "acme"\n}\n';
    expect(withCliDependency(input, null)).toBe(input);
  });

  it("a caret version is added to devDependencies in sorted order", () => {
    const input = `${JSON.stringify(
      {
        name: "acme",
        scripts: { dev: "next dev" },
        dependencies: { next: "^16.0.0" },
        devDependencies: { eslint: "^9", zod: "^4" },
      },
      null,
      2,
    )}\n`;
    expect(withCliDependency(input, "^0.2.0")).toBe(
      [
        "{",
        '  "name": "acme",',
        '  "scripts": {',
        '    "dev": "next dev"',
        "  },",
        '  "dependencies": {',
        '    "next": "^16.0.0"',
        "  },",
        '  "devDependencies": {',
        '    "eslint": "^9",',
        '    "gato-cli": "^0.2.0",',
        '    "zod": "^4"',
        "  }",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("devDependencies are sorted by code point, not by locale", () => {
    const input = JSON.stringify({
      devDependencies: { zod: "^4", "@types/node": "^22", Zeta: "1.0.0" },
    });
    const out = JSON.parse(withCliDependency(input, "^0.2.0")) as {
      devDependencies: Record<string, string>;
    };
    expect(Object.keys(out.devDependencies)).toEqual([
      "@types/node",
      "Zeta",
      "gato-cli",
      "zod",
    ]);
  });

  it("an unsorted input is sorted on output", () => {
    const input = JSON.stringify({
      devDependencies: { zod: "^4", eslint: "^9" },
    });
    const out = JSON.parse(withCliDependency(input, "^0.2.0")) as {
      devDependencies: Record<string, string>;
    };
    expect(Object.keys(out.devDependencies)).toEqual([
      "eslint",
      "gato-cli",
      "zod",
    ]);
  });

  it("missing devDependencies are created with gato-cli only", () => {
    const input = JSON.stringify({
      name: "acme",
      dependencies: { next: "^16.0.0" },
    });
    const out = withCliDependency(input, "^0.2.0");
    expect(JSON.parse(out)).toEqual({
      name: "acme",
      dependencies: { next: "^16.0.0" },
      devDependencies: { "gato-cli": "^0.2.0" },
    });
    expect(out.endsWith("}\n")).toBe(true);
    expect(out).toContain(
      '\n  "devDependencies": {\n    "gato-cli": "^0.2.0"\n  }',
    );
  });

  it("an existing gato-cli value is replaced", () => {
    const input = JSON.stringify({
      devDependencies: { "gato-cli": "^0.1.0", vitest: "^4" },
    });
    expect(
      JSON.parse(withCliDependency(input, "file:/t/gato-cli-0.2.0.tgz")),
    ).toEqual({
      devDependencies: {
        "gato-cli": "file:/t/gato-cli-0.2.0.tgz",
        vitest: "^4",
      },
    });
  });

  it("dependencies and other fields are left as they were", () => {
    const input = JSON.stringify({
      name: "acme",
      version: "0.1.0",
      private: true,
      dependencies: { zod: "^4", next: "^16.0.0" },
      devDependencies: {},
    });
    const out = JSON.parse(withCliDependency(input, "^0.2.0")) as Record<
      string,
      unknown
    >;
    expect(out).toEqual({
      name: "acme",
      version: "0.1.0",
      private: true,
      dependencies: { zod: "^4", next: "^16.0.0" },
      devDependencies: { "gato-cli": "^0.2.0" },
    });
    expect(Object.keys(out.dependencies as object)).toEqual(["zod", "next"]);
    expect(Object.keys(out)).toEqual([
      "name",
      "version",
      "private",
      "dependencies",
      "devDependencies",
    ]);
  });

  const packageName = fc.stringMatching(/^[a-z][a-z0-9-]{0,9}$/);
  const packageJson = fc.record({
    name: packageName,
    devDependencies: fc.dictionary(packageName, fc.constant("^1.0.0")),
  });

  test.prop([packageJson, fc.integer({ min: 0, max: 6 })])(
    "null never changes the text",
    (value, indent) => {
      const input = JSON.stringify(value, null, indent);
      expect(withCliDependency(input, null)).toBe(input);
    },
  );

  test.prop([packageJson])(
    "a value is set, keys ascend and output is two-space JSON with a newline",
    (value) => {
      const out = withCliDependency(JSON.stringify(value), "^0.2.0");
      const parsed = JSON.parse(out) as {
        name: string;
        devDependencies: Record<string, string>;
      };
      expect(parsed.name).toBe(value.name);
      expect(parsed.devDependencies["gato-cli"]).toBe("^0.2.0");
      const keys = Object.keys(parsed.devDependencies);
      for (let index = 1; index < keys.length; index += 1) {
        expect((keys[index - 1] as string) < (keys[index] as string)).toBe(
          true,
        );
      }
      expect(out).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
    },
  );
});

function packageJsonText(value: Record<string, unknown>): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

describe("applyModuleScripts", () => {
  it("adds a script the manifest declares and the project lacks", () => {
    const out = JSON.parse(
      applyModuleScripts(
        packageJsonText({ name: "p", scripts: { dev: "next dev" } }),
        [manifestOf("jobs", { scripts: { "worker:build": "x" } })],
      ),
    );
    expect(out).toEqual({
      name: "p",
      scripts: { dev: "next dev", "worker:build": "x" },
    });
  });

  it("returns the same string when the project already has the script with the same value", () => {
    const input = packageJsonText({
      name: "p",
      scripts: { dev: "next dev", "worker:build": "x" },
    });
    expect(
      applyModuleScripts(input, [
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
      ]),
    ).toBe(input);
  });

  it("rejects a project script with the same name and another value, naming the owning module", () => {
    expect(() =>
      applyModuleScripts(
        packageJsonText({ scripts: { "worker:build": "y" } }),
        [manifestOf("jobs", { scripts: { "worker:build": "x" } })],
      ),
    ).toThrow(
      new Error("package.json script worker:build is owned by module jobs"),
    );
  });

  it("rejects two manifests declaring one script name with different values", () => {
    expect(() =>
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("a", { scripts: { "worker:build": "x" } }),
        manifestOf("b", { scripts: { "worker:build": "y" } }),
      ]),
    ).toThrow(new Error("script worker:build is declared by modules a and b"));
  });

  it("accepts two manifests declaring one script name with the same value", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("a", { scripts: { "worker:build": "x" } }),
        manifestOf("b", { scripts: { "worker:build": "x" } }),
      ]),
    );
    expect(out.scripts).toEqual({ "worker:build": "x" });
  });

  it("creates the scripts section when the project has none", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ name: "p" }), [
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
      ]),
    );
    expect(out).toEqual({ name: "p", scripts: { "worker:build": "x" } });
  });

  it("keeps project scripts no manifest declares and every other field", () => {
    const out = JSON.parse(
      applyModuleScripts(
        packageJsonText({
          name: "p",
          version: "0.1.0",
          scripts: { dev: "next dev", own: "echo own" },
          dependencies: { zod: "^4.3.6" },
        }),
        [manifestOf("jobs", { scripts: { "worker:build": "x" } })],
      ),
    );
    expect(out).toEqual({
      name: "p",
      version: "0.1.0",
      scripts: { dev: "next dev", own: "echo own", "worker:build": "x" },
      dependencies: { zod: "^4.3.6" },
    });
  });

  it("writes two-space indentation and a trailing newline", () => {
    expect(
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
      ]),
    ).toBe('{\n  "scripts": {\n    "worker:build": "x"\n  }\n}\n');
  });

  it("composes verify:modules in the given order, a before b", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("a", { verify: "npm run a" }),
        manifestOf("b", { verify: "npm run b" }),
      ]),
    );
    expect(out.scripts).toEqual({ "verify:modules": "npm run a && npm run b" });
  });

  it("composes verify:modules in the given order, b before a", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("b", { verify: "npm run b" }),
        manifestOf("a", { verify: "npm run a" }),
      ]),
    );
    expect(out.scripts).toEqual({ "verify:modules": "npm run b && npm run a" });
  });

  it("skips manifests without verify when composing verify:modules", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("core"),
        manifestOf("a", { verify: "npm run a" }),
        manifestOf("mid"),
        manifestOf("c", { verify: "npm run c" }),
      ]),
    );
    expect(out.scripts).toEqual({ "verify:modules": "npm run a && npm run c" });
  });

  it("a single manifest with verify gives verify:modules without a separator", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ scripts: {} }), [
        manifestOf("a", { verify: "npm run a" }),
      ]),
    );
    expect(out.scripts).toEqual({ "verify:modules": "npm run a" });
  });

  it("adds no verify:modules key when no manifest declares verify", () => {
    const out = JSON.parse(
      applyModuleScripts(packageJsonText({ scripts: { dev: "next dev" } }), [
        manifestOf("core"),
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
      ]),
    );
    expect(out.scripts).toEqual({ dev: "next dev", "worker:build": "x" });
    expect("verify:modules" in out.scripts).toBe(false);
  });

  it("deletes an existing verify:modules when no manifest declares verify", () => {
    const out = JSON.parse(
      applyModuleScripts(
        packageJsonText({
          scripts: { dev: "next dev", "verify:modules": "npm run gone" },
        }),
        [manifestOf("core")],
      ),
    );
    expect(out.scripts).toEqual({ dev: "next dev" });
  });

  it("replaces a stale verify:modules with the composed one", () => {
    const out = JSON.parse(
      applyModuleScripts(
        packageJsonText({ scripts: { "verify:modules": "npm run gone" } }),
        [manifestOf("a", { verify: "npm run a" })],
      ),
    );
    expect(out.scripts).toEqual({ "verify:modules": "npm run a" });
  });

  test.prop([
    fc.uniqueArray(fc.stringMatching(/^[a-z]{1,6}$/), {
      minLength: 1,
      maxLength: 5,
    }),
  ])(
    "verify:modules lists every verify command once, in manifest order",
    (names) => {
      const out = JSON.parse(
        applyModuleScripts(
          packageJsonText({ scripts: {} }),
          names.map((name) => manifestOf(name, { verify: `check ${name}` })),
        ),
      );
      expect(out.scripts["verify:modules"].split(" && ")).toEqual(
        names.map((name) => `check ${name}`),
      );
    },
  );
});

describe("removeModuleScripts", () => {
  it("deletes the removed module's scripts and keeps the others", () => {
    const out = JSON.parse(
      removeModuleScripts(
        packageJsonText({
          scripts: {
            dev: "next dev",
            "worker:build": "x",
            "worker:start": "y",
          },
        }),
        manifestOf("jobs", {
          scripts: { "worker:build": "x", "worker:start": "y" },
        }),
        [manifestOf("core")],
      ),
    );
    expect(out.scripts).toEqual({ dev: "next dev" });
  });

  it("keeps a script of the same name that a remaining manifest declares", () => {
    const out = JSON.parse(
      removeModuleScripts(
        packageJsonText({
          scripts: { "worker:build": "x", "worker:start": "y" },
        }),
        manifestOf("jobs", {
          scripts: { "worker:build": "x", "worker:start": "y" },
        }),
        [
          manifestOf("core"),
          manifestOf("reports", { scripts: { "worker:build": "x" } }),
        ],
      ),
    );
    expect(out.scripts).toEqual({ "worker:build": "x" });
  });

  it("leaves scripts alone when the removed module declares none", () => {
    const out = JSON.parse(
      removeModuleScripts(
        packageJsonText({ scripts: { dev: "next dev", own: "echo own" } }),
        manifestOf("demo"),
        [manifestOf("core")],
      ),
    );
    expect(out.scripts).toEqual({ dev: "next dev", own: "echo own" });
  });

  it("accepts a package.json without scripts", () => {
    const out = JSON.parse(
      removeModuleScripts(
        packageJsonText({ name: "p" }),
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
        [],
      ),
    );
    expect(out.name).toBe("p");
    expect(out.scripts?.["worker:build"]).toBeUndefined();
  });

  it("writes two-space indentation and a trailing newline", () => {
    expect(
      removeModuleScripts(
        packageJsonText({ scripts: { dev: "next dev", "worker:build": "x" } }),
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
        [],
      ),
    ).toBe('{\n  "scripts": {\n    "dev": "next dev"\n  }\n}\n');
  });
});

describe("applyModuleScripts: unchanged input", () => {
  it("returns a 4-space indented file without a trailing newline byte for byte when the scripts already match", () => {
    const input =
      '{\n    "name": "p",\n    "scripts": {\n        "worker:build": "x",\n        "verify:modules": "npm run a && npm run b"\n    }\n}';
    expect(
      applyModuleScripts(input, [
        manifestOf("a", {
          scripts: { "worker:build": "x" },
          verify: "npm run a",
        }),
        manifestOf("b", { verify: "npm run b" }),
      ]),
    ).toBe(input);
  });

  it("does not add a scripts key to a file without one when no manifest declares scripts or verify", () => {
    const input = '{"name":"p","dependencies":{"zod":"^4.3.6"}}';
    expect(
      applyModuleScripts(input, [manifestOf("core"), manifestOf("demo")]),
    ).toBe(input);
  });

  it("returns the input byte for byte when verify:modules already holds the composed value", () => {
    const input = '{ "scripts": { "verify:modules": "npm run a" } }';
    expect(
      applyModuleScripts(input, [manifestOf("a", { verify: "npm run a" })]),
    ).toBe(input);
  });

  test.prop([
    fc.record(
      {
        name: fc.stringMatching(/^[a-z]{1,8}$/),
        scripts: fc.dictionary(
          fc.stringMatching(/^[a-z]{1,6}(:[a-z]{1,6})?$/),
          fc.string({ maxLength: 12 }),
          { maxKeys: 4 },
        ),
        dependencies: fc.dictionary(
          fc.stringMatching(/^[a-z]{1,8}$/),
          fc.constant("1.0.0"),
          { maxKeys: 3 },
        ),
      },
      { requiredKeys: ["name"] },
    ),
    fc.constantFrom<string | number>(0, 2, 4, "\t"),
    fc.boolean(),
    fc.uniqueArray(fc.stringMatching(/^[a-z]{1,6}$/), { maxLength: 4 }),
  ])(
    "returns any formatting byte for byte when the manifests declare no scripts and no verify",
    (packageJson, indent, trailingNewline, names) => {
      const input = `${JSON.stringify(packageJson, null, indent)}${trailingNewline ? "\n" : ""}`;
      expect(
        applyModuleScripts(
          input,
          names.map((name) => manifestOf(name)),
        ),
      ).toBe(input);
    },
  );
});

describe("removeModuleScripts: package.json without scripts", () => {
  it("does not add a scripts key", () => {
    const out = JSON.parse(
      removeModuleScripts(
        '{ "name": "p" }',
        manifestOf("jobs", { scripts: { "worker:build": "x" } }),
        [],
      ),
    );
    expect(out).toEqual({ name: "p" });
    expect("scripts" in out).toBe(false);
  });
});

describe("stripUninstalledModuleScripts", () => {
  const catalog = [
    manifestOf("core"),
    manifestOf("demo", {
      scripts: { "demo:run": "tsx demo.ts", "demo:check": "tsx check.ts" },
    }),
    manifestOf("other", { scripts: { "demo:run": "tsx demo.ts" } }),
  ];
  const withScripts = (scripts: Record<string, string>) =>
    `${JSON.stringify({ name: "acme", scripts }, null, 2)}\n`;

  it("drops scripts declared only by modules that are not installed", () => {
    const out = stripUninstalledModuleScripts(
      withScripts({
        dev: "next dev",
        "demo:run": "tsx demo.ts",
        "demo:check": "tsx check.ts",
      }),
      [catalog[0]],
      catalog,
    );
    expect(out).toBe(withScripts({ dev: "next dev" }));
  });

  it("keeps scripts that no module declares", () => {
    const input = withScripts({ dev: "next dev", "keep:me": "echo keep" });
    expect(stripUninstalledModuleScripts(input, [catalog[0]], catalog)).toBe(
      input,
    );
  });

  it("keeps the scripts of installed modules", () => {
    const input = withScripts({
      dev: "next dev",
      "demo:run": "tsx demo.ts",
      "demo:check": "tsx check.ts",
    });
    expect(
      stripUninstalledModuleScripts(input, [catalog[0], catalog[1]], catalog),
    ).toBe(input);
  });

  it("keeps a script declared by an installed module and by an uninstalled one", () => {
    const out = stripUninstalledModuleScripts(
      withScripts({ "demo:run": "tsx demo.ts", "demo:check": "tsx check.ts" }),
      [catalog[0], catalog[2]],
      catalog,
    );
    expect(out).toBe(withScripts({ "demo:run": "tsx demo.ts" }));
  });

  it("leaves a package.json without scripts byte-identical", () => {
    const input = `${JSON.stringify({ name: "acme" }, null, 2)}\n`;
    expect(stripUninstalledModuleScripts(input, [catalog[0]], catalog)).toBe(
      input,
    );
  });

  test.prop([fc.array(fc.stringMatching(/^[a-z]{1,6}:[a-z]{1,6}$/))])(
    "stripping twice equals stripping once and never drops undeclared scripts",
    (extraNames) => {
      const scripts: Record<string, string> = {
        "demo:run": "tsx demo.ts",
        "demo:check": "tsx check.ts",
      };
      for (const name of extraNames) {
        if (name !== "demo:run" && name !== "demo:check") {
          scripts[`x-${name}`] = "echo x";
        }
      }
      const once = stripUninstalledModuleScripts(
        withScripts(scripts),
        [catalog[0]],
        catalog,
      );
      const twice = stripUninstalledModuleScripts(once, [catalog[0]], catalog);
      const kept = Object.keys(JSON.parse(once).scripts);
      expect(twice).toBe(once);
      expect(kept.filter((name) => name.startsWith("demo:"))).toEqual([]);
      expect(kept.length).toBe(Object.keys(scripts).length - 2);
    },
  );
});

describe("withoutRepositoryScripts", () => {
  const REPOSITORY_ONLY = ["docs/**", "apps/stories/**"];

  function scriptsAfter(scripts: Record<string, string>): unknown {
    return JSON.parse(
      withoutRepositoryScripts(JSON.stringify({ scripts }), REPOSITORY_ONLY),
    ).scripts;
  }

  it.each([
    ["--workspace with a space", "npm run dev --workspace apps/stories"],
    ["--workspace with an equals sign", "npm run dev --workspace=apps/stories"],
    ["-w", "npm run dev -w apps/stories"],
    ["-w with an equals sign", "npm run dev -w=apps/stories"],
    ["the option before the command", "npm -w apps/stories run dev"],
    ["a leading ./", "npm run dev -w ./apps/stories"],
    ["a trailing slash", "npm run dev -w apps/stories/"],
    ["a leading ./ and a trailing slash", "npm run dev -w ./apps/stories/"],
    ["double quotes", 'npm run dev --workspace "apps/stories"'],
    ["single quotes", "npm run dev --workspace='./apps/stories/'"],
    ["a semicolon after the path", "npm run dev -w apps/stories; echo done"],
    ["an operator right after the path", "npm run dev -w apps/stories&&echo"],
  ])("drops a script that names the workspace with %s", (_form, command) => {
    expect(scriptsAfter({ dev: "next dev", stories: command })).toEqual({
      dev: "next dev",
    });
  });

  it.each([
    [
      "first",
      "npm run build -w apps/stories && npm run build -w packages/env && next build",
    ],
    [
      "last",
      "next build && npm run build -w packages/env && npm run build -w apps/stories",
    ],
  ])(
    "drops a chained command as a whole when the workspace comes %s",
    (_position, command) => {
      expect(scriptsAfter({ "build:all": command, dev: "next dev" })).toEqual({
        dev: "next dev",
      });
    },
  );

  it.each([
    ["a workspace that ships", "npm run build --workspace packages/env"],
    ["a longer directory name", "npm run dev -w apps/stories-extra"],
    ["the package name", "npm run dev --workspace @gatojs/stories"],
    ["every workspace", "npm run build --workspaces apps/stories"],
    ["another option that ends with -w", "tool --show-w apps/stories"],
    ["the path without the option", "eslint apps/stories"],
  ])("keeps a script that names %s", (_case, command) => {
    expect(scriptsAfter({ check: command })).toEqual({ check: command });
  });

  it.each([
    [
      "no script of a repository-only workspace",
      '{"name":"acme",\n\t"scripts": { "dev":"next dev" }}',
    ],
    ["no scripts", '{ "name":"acme" }\n\n'],
  ])("returns a package.json with %s byte for byte", (_case, input) => {
    expect(withoutRepositoryScripts(input, REPOSITORY_ONLY)).toBe(input);
  });

  it("returns the text byte for byte when nothing is repository-only", () => {
    const input = '{"scripts":{"stories":"npm run dev -w apps/stories"}}';
    expect(withoutRepositoryScripts(input, [])).toBe(input);
  });

  it("matches a path with a trailing slash against a rule for one file", () => {
    expect(
      withoutRepositoryScripts(
        '{"scripts":{"stories":"npm run dev -w apps/stories/"}}',
        ["apps/stories/package.json"],
      ),
    ).toBe('{\n  "scripts": {}\n}\n');
  });

  it("changes nothing else in package.json", () => {
    expect(
      withoutRepositoryScripts(
        JSON.stringify({
          name: "acme",
          version: "1.2.3",
          workspaces: ["packages/*", "apps/*"],
          scripts: {
            start: "next start",
            stories: "npm run dev --workspace apps/stories",
            build: "next build",
          },
          devDependencies: { vitest: "^4.0.0", eslint: "^9.0.0" },
          dependencies: { next: "^16.0.0" },
        }),
        REPOSITORY_ONLY,
      ),
    ).toBe(`{
  "name": "acme",
  "version": "1.2.3",
  "workspaces": [
    "packages/*",
    "apps/*"
  ],
  "scripts": {
    "start": "next start",
    "build": "next build"
  },
  "devDependencies": {
    "vitest": "^4.0.0",
    "eslint": "^9.0.0"
  },
  "dependencies": {
    "next": "^16.0.0"
  }
}
`);
  });
});
