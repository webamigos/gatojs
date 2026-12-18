import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { renderMessagesType, renderRegistry } from "../registry.js";

const base = {
  hasModuleTs: false,
  hasEnv: false,
  hasAuth: false,
  hasAuthClient: false,
  hasAuditSink: false,
  hasLogSink: false,
  hasMailTransport: false,
  hasEvents: false,
  hasSubscribers: false,
  hasCommandHooks: false,
  hasSlots: false,
  hasClientSlots: false,
  hasSetup: false,
  hasJobs: false,
  hasJobRuntime: false,
  hasDevtoolsTabs: false,
  hasMailAttachments: false,
  hasComponents: false,
  version: "1.0.0",
  locales: ["pl", "en"],
};

const BOTH = ["pl", "en"] as ("pl" | "en")[];
const IMPORT_LINE =
  'export const projectMessageOverrides = () => import("@/gato.messages");';
const NULL_LINE = "export const projectMessageOverrides = null;";

describe("renderRegistry: project message overrides", () => {
  it("with hasGatoMessages the server registry imports src/gato.messages lazily", () => {
    const { serverRegistry } = renderRegistry([], BOTH, {
      hasGatoConfig: false,
      hasGatoMessages: true,
    });
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(IMPORT_LINE);
    expect(lines).not.toContain(NULL_LINE);
  });

  it("without hasGatoMessages the server registry exports null", () => {
    const { serverRegistry } = renderRegistry([], BOTH, {
      hasGatoConfig: false,
    });
    const lines = serverRegistry.split("\n");

    expect(lines).toContain(NULL_LINE);
    expect(lines).not.toContain(IMPORT_LINE);
  });

  it("hasGatoMessages false behaves like the option being absent", () => {
    expect(
      renderRegistry([], BOTH, { hasGatoConfig: false, hasGatoMessages: false })
        .serverRegistry,
    ).toBe(renderRegistry([], BOTH, { hasGatoConfig: false }).serverRegistry);
  });

  it("no other generated file mentions the project messages file", () => {
    const files = renderRegistry([], BOTH, {
      hasGatoConfig: false,
      hasGatoMessages: true,
    });

    expect(files.data).not.toContain("gato.messages");
    expect(files.server).not.toContain("gato.messages");
    expect(files.client).not.toContain("gato.messages");
    expect(files.devtools).not.toContain("gato.messages");
  });
});

describe("renderRegistry: message loaders", () => {
  const demo = { name: "demo", ...base };

  it("the server registry loads core messages per locale", () => {
    const { serverRegistry } = renderRegistry([], BOTH);

    expect(serverRegistry).toContain("export const coreMessages");
    expect(serverRegistry).toContain(
      'pl: () => import("@/app/messages/pl.json").then((m) => m.default),',
    );
    expect(serverRegistry).toContain(
      'en: () => import("@/app/messages/en.json").then((m) => m.default),',
    );
  });

  it("a single locale produces a single core loader", () => {
    const { serverRegistry } = renderRegistry([], ["pl"]);

    expect(serverRegistry).toContain("@/app/messages/pl.json");
    expect(serverRegistry).not.toContain("@/app/messages/en.json");
  });

  it("moduleMessages moves from modules.generated to the server registry", () => {
    const { server, serverRegistry } = renderRegistry([demo], BOTH);

    expect(server).not.toContain("moduleMessages");
    expect(server).not.toContain("MessageLoader");
    expect(serverRegistry).toContain(
      "export const moduleMessages: Record<MessageLocale, MessageLoader[]> = {",
    );
    expect(serverRegistry).toContain("export type MessageLoader");
  });

  it("the moved module loaders still go through enabledEntries and the project config", () => {
    const { serverRegistry } = renderRegistry([demo], BOTH, {
      hasGatoConfig: true,
    });

    expect(serverRegistry).toContain("pl: enabledEntries<MessageLoader>([");
    expect(serverRegistry).toContain(
      '{ module: "demo", value: { key: "demo", load: () => import("@/features/demo/i18n/pl.json").then((m) => m.default) } },',
    );
    expect(serverRegistry).toContain("], gatoConfig),");
    expect(serverRegistry).toContain("import { enabledEntries");
  });

  it("a module without translations has no loader and no namespace", () => {
    const { serverRegistry } = renderRegistry([{ ...demo, locales: [] }], BOTH);

    expect(serverRegistry).not.toContain("@/features/demo/i18n");
    expect(serverRegistry).not.toContain('"demo"');
  });

  it("messageNamespaces lists the modules with translations in order", () => {
    const { serverRegistry } = renderRegistry(
      [
        { ...base, name: "auth" },
        { ...base, name: "billing", locales: [] },
        { ...base, name: "uploads" },
      ],
      BOTH,
    );

    expect(serverRegistry.split("\n")).toContain(
      'export const messageNamespaces = ["auth", "uploads"] as const;',
    );
  });

  it("messageNamespaces is not filtered by the project config", () => {
    const { serverRegistry } = renderRegistry([demo], BOTH, {
      hasGatoConfig: true,
    });

    expect(serverRegistry.split("\n")).toContain(
      'export const messageNamespaces = ["demo"] as const;',
    );
  });
});

describe("renderMessagesType", () => {
  const auth = { ...base, name: "auth" };
  const uploads = { ...base, name: "uploads" };

  it("types the messages of every locale from that locale's core and feature files", () => {
    expect(renderMessagesType([auth, uploads], ["pl", "en"])).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import type corePl from "@/app/messages/pl.json";',
        'import type authPl from "@/features/auth/i18n/pl.json";',
        'import type uploadsPl from "@/features/uploads/i18n/pl.json";',
        'import type coreEn from "@/app/messages/en.json";',
        'import type authEn from "@/features/auth/i18n/en.json";',
        'import type uploadsEn from "@/features/uploads/i18n/en.json";',
        "",
        "export type GatoMessages = {",
        "  pl: typeof corePl & {",
        "    auth: typeof authPl;",
        "    uploads: typeof uploadsPl;",
        "  };",
        "  en: typeof coreEn & {",
        "    auth: typeof authEn;",
        "    uploads: typeof uploadsEn;",
        "  };",
        "};",
        "export type MessageLocale = keyof GatoMessages;",
        "",
      ].join("\n"),
    );
  });

  it("types an en-first project per locale too", () => {
    expect(renderMessagesType([auth], ["en", "pl"])).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import type coreEn from "@/app/messages/en.json";',
        'import type authEn from "@/features/auth/i18n/en.json";',
        'import type corePl from "@/app/messages/pl.json";',
        'import type authPl from "@/features/auth/i18n/pl.json";',
        "",
        "export type GatoMessages = {",
        "  en: typeof coreEn & {",
        "    auth: typeof authEn;",
        "  };",
        "  pl: typeof corePl & {",
        "    auth: typeof authPl;",
        "  };",
        "};",
        "export type MessageLocale = keyof GatoMessages;",
        "",
      ].join("\n"),
    );
  });

  it("types only core messages per locale when no feature has translations", () => {
    expect(renderMessagesType([], ["pl", "en"])).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import type corePl from "@/app/messages/pl.json";',
        'import type coreEn from "@/app/messages/en.json";',
        "",
        "export type GatoMessages = {",
        "  pl: typeof corePl;",
        "  en: typeof coreEn;",
        "};",
        "export type MessageLocale = keyof GatoMessages;",
        "",
      ].join("\n"),
    );
  });

  it("names a hyphenated feature by a camelCase import per locale", () => {
    const lines = renderMessagesType(
      [{ ...base, name: "api-keys" }],
      ["pl", "en"],
    ).split("\n");

    expect(lines).toContain(
      'import type apiKeysPl from "@/features/api-keys/i18n/pl.json";',
    );
    expect(lines).toContain(
      'import type apiKeysEn from "@/features/api-keys/i18n/en.json";',
    );
    expect(lines).toContain('    "api-keys": typeof apiKeysPl;');
    expect(lines).toContain('    "api-keys": typeof apiKeysEn;');
  });

  it("leaves out a feature without translations", () => {
    const text = renderMessagesType(
      [auth, { ...base, name: "billing", locales: [] }],
      ["pl", "en"],
    );

    expect(text).not.toContain("billing");
  });

  test.prop([
    fc.uniqueArray(fc.stringMatching(/^[a-z0-9]{1,6}$/), {
      minLength: 1,
      maxLength: 4,
    }),
  ])(
    "names every feature once per locale as an import and as a property",
    (suffixes) => {
      const features = suffixes.map((suffix) => ({
        ...base,
        name: `f${suffix}`,
      }));

      const lines = renderMessagesType(features, ["pl", "en"]).split("\n");

      for (const { name } of features) {
        expect(lines).toContain(
          `import type ${name}Pl from "@/features/${name}/i18n/pl.json";`,
        );
        expect(lines).toContain(
          `import type ${name}En from "@/features/${name}/i18n/en.json";`,
        );
        expect(lines).toContain(`    ${name}: typeof ${name}Pl;`);
        expect(lines).toContain(`    ${name}: typeof ${name}En;`);
      }
    },
  );
});

describe("renderRegistry: locale codes with a region", () => {
  const auth = { ...base, name: "auth", locales: ["en", "pt-BR"] };

  it("quotes a region locale as a key of the core and module loaders", () => {
    const { serverRegistry } = renderRegistry([auth], ["en", "pt-BR"]);

    expect(serverRegistry).toContain(
      [
        "export const coreMessages: Record<MessageLocale, () => Promise<Record<string, unknown>>> = {",
        '  en: () => import("@/app/messages/en.json").then((m) => m.default),',
        '  "pt-BR": () => import("@/app/messages/pt-BR.json").then((m) => m.default),',
        "};",
        "export const moduleMessages: Record<MessageLocale, MessageLoader[]> = {",
        "  en: enabledEntries<MessageLoader>([",
        '    { module: "auth", value: { key: "auth", load: () => import("@/features/auth/i18n/en.json").then((m) => m.default) } },',
        "  ], gatoConfig),",
        '  "pt-BR": enabledEntries<MessageLoader>([',
        '    { module: "auth", value: { key: "auth", load: () => import("@/features/auth/i18n/pt-BR.json").then((m) => m.default) } },',
        "  ], gatoConfig),",
        "};",
      ].join("\n"),
    );
  });

  it("quotes a region locale without module translations as an empty loader list", () => {
    const { serverRegistry } = renderRegistry(
      [{ ...base, name: "auth", locales: ["en"] }],
      ["en", "es-419"],
    );

    expect(serverRegistry.split("\n")).toContain('  "es-419": [],');
    expect(serverRegistry.split("\n")).toContain(
      '  "es-419": () => import("@/app/messages/es-419.json").then((m) => m.default),',
    );
  });

  it("types the loaders by MessageLocale imported from the messages type", () => {
    const lines = renderRegistry([auth], ["en", "pt-BR"]).serverRegistry.split(
      "\n",
    );

    expect(lines).toContain(
      'import type { MessageLocale } from "@/i18n/messages.generated";',
    );
    expect(lines).not.toContain('import type { Locale } from "@/i18n/config";');
  });
});

describe("renderMessagesType: locale codes with a region", () => {
  it("names a region locale by its identifier and quotes it as a property", () => {
    expect(
      renderMessagesType(
        [{ ...base, name: "auth", locales: ["en", "pt-BR"] }],
        ["en", "pt-BR"],
      ),
    ).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import type coreEn from "@/app/messages/en.json";',
        'import type authEn from "@/features/auth/i18n/en.json";',
        'import type corePtBr from "@/app/messages/pt-BR.json";',
        'import type authPtBr from "@/features/auth/i18n/pt-BR.json";',
        "",
        "export type GatoMessages = {",
        "  en: typeof coreEn & {",
        "    auth: typeof authEn;",
        "  };",
        '  "pt-BR": typeof corePtBr & {',
        "    auth: typeof authPtBr;",
        "  };",
        "};",
        "export type MessageLocale = keyof GatoMessages;",
        "",
      ].join("\n"),
    );
  });

  it("names a numeric region and a three-letter language without a hyphen", () => {
    expect(renderMessagesType([], ["es-419", "fil", "zh-TW"])).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import type coreEs419 from "@/app/messages/es-419.json";',
        'import type coreFil from "@/app/messages/fil.json";',
        'import type coreZhTw from "@/app/messages/zh-TW.json";',
        "",
        "export type GatoMessages = {",
        '  "es-419": typeof coreEs419;',
        "  fil: typeof coreFil;",
        '  "zh-TW": typeof coreZhTw;',
        "};",
        "export type MessageLocale = keyof GatoMessages;",
        "",
      ].join("\n"),
    );
  });

  it("names a hyphenated feature in a region locale by camelCase and the locale identifier", () => {
    const lines = renderMessagesType(
      [{ ...base, name: "api-keys", locales: ["pt-BR"] }],
      ["pt-BR"],
    ).split("\n");

    expect(lines).toContain(
      'import type apiKeysPtBr from "@/features/api-keys/i18n/pt-BR.json";',
    );
    expect(lines).toContain('    "api-keys": typeof apiKeysPtBr;');
  });
});
