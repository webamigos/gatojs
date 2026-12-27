// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDevtoolsTabRegistry } from "@/features/devtools/contracts/devtools-tabs";
import { devtoolsTabs } from "../devtools";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("devtools module tab definitions", () => {
  it("declares the Mail tab at priority 60 and the Services tab at priority 70, each for its own kind", () => {
    expect(devtoolsTabs).toStrictEqual([
      {
        id: "devtools.mail",
        priority: 60,
        label: "Mail",
        labelKey: "devtools.mail.title",
        kinds: ["devtools.mail"],
        component: expect.any(Function),
      },
      {
        id: "devtools.services",
        priority: 70,
        label: "Services",
        labelKey: "devtools.services.title",
        kinds: ["devtools.service-call"],
        component: expect.any(Function),
      },
    ]);
  });

  it("passes the dev console tab registry as the devtools module's tabs, Mail first", () => {
    const registry = createDevtoolsTabRegistry([
      { module: "devtools", value: devtoolsTabs },
    ]);

    expect(registry.map(({ module, id }) => [module, id])).toStrictEqual([
      ["devtools", "devtools.mail"],
      ["devtools", "devtools.services"],
    ]);
  });

  it("is rejected when the same tab declares a kind outside the devtools prefix", () => {
    expect(() =>
      createDevtoolsTabRegistry([
        {
          module: "devtools",
          value: [{ ...devtoolsTabs[0], kinds: ["mail.sent"] }],
        },
      ]),
    ).toThrow(
      'devtools tab devtools.mail has a kind outside "devtools.": mail.sent',
    );
  });

  it("loads a component as the default export of the mail tab", async () => {
    const loaded = await devtoolsTabs[0].component();

    expect(typeof loaded.default).toBe("function");
  });

  it("loads a component as the default export of the services tab", async () => {
    const services = devtoolsTabs.find(({ id }) => id === "devtools.services");

    const loaded = await services?.component();

    expect(typeof loaded?.default).toBe("function");
  });

  it.each(["mail-tab", "services-tab"])(
    "keeps the component %s a client component",
    (name) => {
      expect(
        readRepoFile(`src/features/devtools/components/${name}.tsx`),
      ).toMatch(/^(?:\/\/[^\n]*\n)*\s*["']use client["']/);
    },
  );
});

describe("devtools extension points", () => {
  it("lists the devtools.mail and devtools.services tabs as experimental", () => {
    const points = JSON.parse(
      readRepoFile("src/features/devtools/extension-points.json"),
    );

    expect(Object.keys(points.devtoolsTabs)).toStrictEqual([
      "devtools.mail",
      "devtools.services",
    ]);
    expect(points.devtoolsTabs["devtools.mail"].stability).toBe("experimental");
    expect(points.devtoolsTabs["devtools.services"].stability).toBe(
      "experimental",
    );
  });
});

describe("src/devtools.generated.ts", () => {
  it("registers the devtools module's tabs from its devtools file", () => {
    const generated = readRepoFile("src/devtools.generated.ts");

    expect(generated).toContain('from "@/features/devtools/devtools"');
    expect(generated).toContain('module: "devtools"');
  });
});

describe("devtools i18n for the Mail tab", () => {
  it("has the English texts", () => {
    const en = JSON.parse(readRepoFile("src/features/devtools/i18n/en.json"));

    expect(en.mail.empty).toBe("No mail recorded yet");
    expect(en.mail["content-hidden"]).toBe(
      "Content hidden: the message carries a secret link",
    );
    expect(en.mail.title).toBe("Mail");
  });

  it("has the Polish texts", () => {
    const pl = JSON.parse(readRepoFile("src/features/devtools/i18n/pl.json"));

    expect(pl.mail.empty).toBe("Nie ma jeszcze żadnych maili");
    expect(pl.mail["content-hidden"]).toBe(
      "Treść ukryta: wiadomość zawiera tajny link",
    );
    expect(pl.mail.title).toBe("Poczta");
  });
});

describe("devtools i18n for the Services tab", () => {
  it("has the English texts", () => {
    const en = JSON.parse(readRepoFile("src/features/devtools/i18n/en.json"));

    expect(en.services).toMatchObject({
      title: "Services",
      empty: "No service calls recorded yet",
      "system-call": "System call",
      attempts: "Attempts",
    });
  });

  it("has the Polish texts", () => {
    const pl = JSON.parse(readRepoFile("src/features/devtools/i18n/pl.json"));

    expect(pl.services).toMatchObject({
      title: "Usługi",
      empty: "Nie ma jeszcze wywołań usług",
      "system-call": "Wywołanie systemowe",
      attempts: "Próby",
    });
  });
});
