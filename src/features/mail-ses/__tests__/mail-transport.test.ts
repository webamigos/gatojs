// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { checkEnv } from "@gatojs/env";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";
import { mailTransportMessage } from "@/shared/lib/mail/testing";

const sdk = vi.hoisted(() => ({
  loaded: false,
  failNextConstruction: false,
  configs: [] as unknown[],
  send: vi.fn<(...args: unknown[]) => Promise<{ MessageId?: string }>>(),
}));

vi.mock("@aws-sdk/client-sesv2", async (importOriginal) => {
  sdk.loaded = true;
  const actual = await importOriginal<typeof import("@aws-sdk/client-sesv2")>();
  class FakeSesClient {
    constructor(config: unknown) {
      sdk.configs.push(config);
      if (sdk.failNextConstruction) {
        sdk.failNextConstruction = false;
        throw new Error("could not load credentials provider");
      }
    }
    send(...args: unknown[]) {
      return sdk.send(...args);
    }
  }
  return { ...actual, SESv2Client: FakeSesClient };
});

vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/server-registry.generated", () => ({
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailAttachmentSources: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

const moduleDir = path.resolve(import.meta.dirname, "..");

const BASE = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/gato_test",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Acme <noreply@example.com>",
};

type MailTransportModule = typeof import("../mail-transport");

let mailTransport: MailTransportModule["mailTransport"];

function fixture() {
  return mailTransportMessage({
    message: { from: { address: "noreply@example.com", name: "Acme" } },
    context: { templateId: "users.welcome" },
  });
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function staticValueImports(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const specifiers: string[] = [];
  for (const statement of source.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      !statement.importClause?.isTypeOnly &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const bindings = statement.importClause?.namedBindings;
      const onlyTypeSpecifiers =
        bindings !== undefined &&
        ts.isNamedImports(bindings) &&
        statement.importClause?.name === undefined &&
        bindings.elements.length > 0 &&
        bindings.elements.every((element) => element.isTypeOnly);
      if (!onlyTypeSpecifiers) {
        specifiers.push(statement.moduleSpecifier.text);
      }
    }
    if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      specifiers.push(statement.moduleSpecifier.text);
    }
  }
  return specifiers;
}

beforeEach(async () => {
  vi.stubEnv("SES_REGION", "eu-west-1");
  vi.stubEnv("AWS_REGION", "us-east-1");
  vi.stubEnv("SES_CONFIGURATION_SET", "app");
  sdk.loaded = false;
  sdk.failNextConstruction = false;
  sdk.configs.length = 0;
  sdk.send.mockReset();
  sdk.send.mockResolvedValue({ MessageId: "0100-abc" });
  vi.resetModules();
  ({ mailTransport } = await import("../mail-transport"));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the mail-ses transport definition", () => {
  it("has the id ses", () => {
    expect(mailTransport.id).toBe("ses");
  });

  it("is not detected from any variable", () => {
    expect(mailTransport.detectFrom).toBeUndefined();
  });

  it("does not load the AWS SDK when the module is imported", () => {
    expect(sdk.loaded).toBe(false);
    expect(sdk.configs).toEqual([]);
  });

  it("loads the AWS SDK on the first send", async () => {
    const { message, context } = fixture();

    await mailTransport.send(message, context);

    expect(sdk.loaded).toBe(true);
  });
});

describe("the mail-ses SES client", () => {
  it("creates one client with the SES_REGION region for two sends", async () => {
    const { message, context } = fixture();

    await mailTransport.send(message, context);
    await mailTransport.send(message, context);

    expect(sdk.configs).toHaveLength(1);
    expect(sdk.configs[0]).toMatchObject({ region: "eu-west-1" });
    expect(sdk.send).toHaveBeenCalledTimes(2);
  });

  it("creates one client for two concurrent first sends", async () => {
    const { message, context } = fixture();

    await Promise.all([
      mailTransport.send(message, context),
      mailTransport.send(message, context),
    ]);

    expect(sdk.configs).toHaveLength(1);
  });

  it("creates the client again on the next send after a failed first creation", async () => {
    sdk.failNextConstruction = true;
    const { message, context } = fixture();

    await expect(mailTransport.send(message, context)).rejects.toThrow();
    expect(sdk.send).not.toHaveBeenCalled();

    await expect(mailTransport.send(message, context)).resolves.toEqual({
      id: "0100-abc",
    });
    expect(sdk.configs).toHaveLength(2);
    expect(sdk.send).toHaveBeenCalledTimes(1);
  });

  it("fails the send with the region message when no region is set", async () => {
    vi.stubEnv("SES_REGION", "");
    vi.stubEnv("AWS_REGION", "");
    const { message, context } = fixture();

    await expect(mailTransport.send(message, context)).rejects.toThrow(
      'SES_REGION or AWS_REGION is required when MAIL_PROVIDER is "ses"',
    );
    expect(sdk.send).not.toHaveBeenCalled();
  });

  it("uses AWS_REGION when SES_REGION is unset", async () => {
    vi.stubEnv("SES_REGION", "");
    const { message, context } = fixture();

    await mailTransport.send(message, context);

    expect(sdk.configs[0]).toMatchObject({ region: "us-east-1" });
  });

  it("passes no credentials to the client, leaving them to the default AWS chain", async () => {
    vi.stubEnv("AWS_ACCESS_KEY_ID", "AKIAEXAMPLE");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "wJalr-secret");
    const { message, context } = fixture();

    await mailTransport.send(message, context);

    const config = sdk.configs[0] as Record<string, unknown>;
    expect(config.credentials).toBeUndefined();
    expect(JSON.stringify(config)).not.toContain("AKIAEXAMPLE");
    expect(JSON.stringify(config)).not.toContain("wJalr-secret");
  });

  it("sends a real SendEmailCommand with the configuration set from SES_CONFIGURATION_SET", async () => {
    const { SendEmailCommand } = await import("@aws-sdk/client-sesv2");
    const { message, context } = fixture();

    await expect(mailTransport.send(message, context)).resolves.toEqual({
      id: "0100-abc",
    });

    const command = sdk.send.mock.calls[0]?.[0] as {
      input: Record<string, unknown>;
    };
    expect(command).toBeInstanceOf(SendEmailCommand);
    expect(command.input.ConfigurationSetName).toBe("app");
    expect(command.input.EmailTags).toEqual([
      { Name: "template", Value: "users_welcome" },
    ]);
    expect(sdk.send.mock.calls[0]?.[1]).toEqual({
      abortSignal: context.signal,
    });
  });
});

describe("mail-ses in the env check with the generated descriptors", () => {
  it("passes with MAIL_PROVIDER=ses and the module enabled", async () => {
    const { envSchema } = await import("../env");

    const result = checkEnv(
      { ...BASE, MAIL_PROVIDER: "ses", SES_REGION: "eu-west-1" },
      [envSchema],
      {
        mailTransports: mailTransportDescriptorsOf(
          [{ module: "mail-ses", value: mailTransport }],
          {},
        ),
      },
    );

    expect(result.ok).toBe(true);
  });

  it("fails with the disabled-module message when mail-ses is disabled", () => {
    const result = checkEnv(
      { ...BASE, MAIL_PROVIDER: "ses", SES_REGION: "eu-west-1" },
      [],
      {
        mailTransports: mailTransportDescriptorsOf(
          [{ module: "mail-ses", value: mailTransport }],
          { modules: { "mail-ses": { enabled: false } } },
        ),
      },
    );

    expect(result).toEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport "ses" comes from module "mail-ses", which is disabled',
        },
      ],
    });
  });
});

describe("mail-ses worker safety", () => {
  it("has the transport files the registry imports", () => {
    expect(existsSync(path.join(moduleDir, "mail-transport.ts"))).toBe(true);
    expect(
      existsSync(path.join(moduleDir, "services", "ses-transport.ts")),
    ).toBe(true);
  });

  it("never imports the AWS SDK statically from a module source file", () => {
    const staticSdkImports = sourceFiles(moduleDir).flatMap((file) =>
      staticValueImports(file)
        .filter((specifier) => specifier.startsWith("@aws-sdk/"))
        .map((specifier) => `${path.relative(moduleDir, file)}: ${specifier}`),
    );

    expect(staticSdkImports).toEqual([]);
  });

  it("never imports nodemailer, Next.js or React from a module source file", () => {
    const forbidden = sourceFiles(moduleDir).flatMap((file) =>
      staticValueImports(file)
        .filter(
          (specifier) =>
            specifier === "nodemailer" ||
            specifier.startsWith("nodemailer/") ||
            specifier === "next" ||
            specifier.startsWith("next/") ||
            specifier === "react",
        )
        .map((specifier) => `${path.relative(moduleDir, file)}: ${specifier}`),
    );

    expect(forbidden).toEqual([]);
  });
});
