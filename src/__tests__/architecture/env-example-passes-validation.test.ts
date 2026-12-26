// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mailTransportDescriptors } from "@/server-registry.generated";
import { parseDotenv } from "../../../scripts/lib/architecture/dotenv";
import { checkEnvExample } from "../../../scripts/lib/architecture/env-example";

function isModuleInstalled(name: string): boolean {
  const state = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), ".gato/state.json"), "utf8"),
  ) as {
    modules: Record<string, unknown>;
  };
  return name in state.modules;
}

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const realEnvExample = fs.readFileSync(
  path.join(repoRoot, ".env.example"),
  "utf8",
);

const hasResend = mailTransportDescriptors.some(
  ({ id, enabled }) => id === "resend" && enabled,
);
const hasSes = mailTransportDescriptors.some(
  ({ id, enabled }) => id === "ses" && enabled,
);
const knows = (transport: string) =>
  mailTransportDescriptors.some(({ id }) => id === transport);

const withoutVariable = (text: string, name: string) =>
  text
    .split("\n")
    .filter((line) => !line.startsWith(`${name}=`))
    .join("\n");

describe("parseDotenv", () => {
  it("czyta pary, pomija komentarze i puste linie, zdejmuje cudzysłowy", () => {
    expect(parseDotenv('A=1\n# x\n\nB="two"\n')).toEqual({ A: "1", B: "two" });
  });

  it("dzieli na pierwszym znaku =", () => {
    expect(parseDotenv("URL=postgres://h/db?a=b&c=d")).toEqual({
      URL: "postgres://h/db?a=b&c=d",
    });
  });

  it("pomija komentarz poprzedzony spacjami i linię bez =", () => {
    expect(parseDotenv("   # KOMENTARZ=1\nBEZ_ROWNA\nA=1")).toEqual({ A: "1" });
  });

  it("przycina klucz i wartość", () => {
    expect(parseDotenv("  KEY  =  value  ")).toEqual({ KEY: "value" });
  });

  it("pusta wartość to pusty napis", () => {
    expect(parseDotenv("RESEND_API_KEY=")).toEqual({ RESEND_API_KEY: "" });
  });

  it("zdejmuje pojedyncze cudzysłowy", () => {
    expect(parseDotenv("A='x y'")).toEqual({ A: "x y" });
  });

  it("zostawia niedopasowane cudzysłowy", () => {
    expect(parseDotenv("A=\"x'\nB='y\nC=z\"")).toEqual({
      A: "\"x'",
      B: "'y",
      C: 'z"',
    });
  });

  it("zdejmuje tylko jedną parę cudzysłowów", () => {
    expect(parseDotenv('A=""x""')).toEqual({ A: '"x"' });
  });

  it("cudzysłów otwierający bez zamykającego na końcu zostaje", () => {
    expect(parseDotenv('A="x"y')).toEqual({ A: '"x"y' });
  });

  it("cudzysłów zamykający bez otwierającego na początku zostaje", () => {
    expect(parseDotenv('A=x"y"')).toEqual({ A: 'x"y"' });
  });

  it("pusta para cudzysłowów daje pusty napis", () => {
    expect(parseDotenv('A=""')).toEqual({ A: "" });
  });

  test.prop([
    fc.stringMatching(/^[A-Z_][A-Z0-9_]*$/),
    fc.stringMatching(/^[ -!#-&(-~]*$/),
  ])(
    "KEY=<wartość bez cudzysłowów i nowych linii> daje tę samą wartość po przycięciu",
    (key, value) => {
      expect(parseDotenv(`${key}=${value}`)).toEqual({ [key]: value.trim() });
    },
  );

  test.prop([
    fc.stringMatching(/^[A-Z_][A-Z0-9_]*$/),
    fc.stringMatching(/^([!#-~]([ -!#-~]*[!#-~])?)?$/),
  ])('KEY="<wartość>" daje wartość bez cudzysłowów', (key, value) => {
    expect(parseDotenv(`${key}="${value}"`)).toEqual({ [key]: value });
  });
});

describe("checkEnvExample", () => {
  let root: string;

  const writeEnvExample = (content: string) => {
    fs.writeFileSync(path.join(root, ".env.example"), content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "arch-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("pełny zestaw z .env.example przechodzi", () => {
    writeEnvExample(realEnvExample);
    expect(checkEnvExample(root)).toEqual([]);
  });

  it("brak DATABASE_URL zgłasza nazwę zmiennej z prefiksem pliku", () => {
    writeEnvExample(withoutVariable(realEnvExample, "DATABASE_URL"));
    expect(checkEnvExample(root)).toEqual([
      expect.stringMatching(/^\.env\.example: DATABASE_URL: /),
    ]);
  });

  it("overrides NODE_ENV to development, so NODE_ENV=production without any mail provider passes", () => {
    const withoutMail = [
      "SMTP_URL",
      "SMTP_HOST",
      "MAIL_PROVIDER",
      "RESEND_API_KEY",
    ].reduce(withoutVariable, realEnvExample);
    writeEnvExample(
      `${withoutMail}\nSMTP_URL=\nSMTP_HOST=\nMAIL_PROVIDER=\nNODE_ENV=production\n`,
    );
    expect(checkEnvExample(root)).toEqual([]);
  });

  it("reports SMTP_URL next to SMTP_HOST even outside production", () => {
    writeEnvExample(
      `${withoutVariable(withoutVariable(realEnvExample, "SMTP_URL"), "SMTP_HOST")}\nSMTP_URL=smtp://127.0.0.1:1025\nSMTP_HOST=relay.internal\n`,
    );
    expect(checkEnvExample(root)).toEqual([
      ".env.example: SMTP_HOST: SMTP_URL is set: drop SMTP_HOST, or drop SMTP_URL and use SMTP_HOST",
    ]);
  });

  it("accepts the defaults a project sets for itself", () => {
    const settings = {
      MULTI_ORG: "true",
      AUTH_PUBLIC_SIGNUP: "true",
      ADMIN_IMPERSONATION: "true",
      IMPERSONATION_SESSION_SECONDS: "600",
      LOG_LEVEL: "debug",
      MAIL_PROVIDER: "console",
      SMTP_URL: "",
    };
    const others = Object.keys(settings).reduce(
      withoutVariable,
      realEnvExample,
    );
    const own = Object.entries(settings).map(
      ([name, value]) => `${name}=${value}`,
    );
    writeEnvExample([others, ...own, ""].join("\n"));
    expect(checkEnvExample(root)).toEqual([]);
  });

  it("names MULTI_ORG when a project sets it to yes", () => {
    writeEnvExample(
      `${withoutVariable(realEnvExample, "MULTI_ORG")}\nMULTI_ORG=yes\n`,
    );
    expect(checkEnvExample(root)).toEqual([
      expect.stringMatching(/^\.env\.example: MULTI_ORG: \S/),
    ]);
  });

  const writeMail = (...lines: string[]) => {
    const withoutMail = [
      "MAIL_PROVIDER",
      "SMTP_URL",
      "SMTP_HOST",
      "RESEND_API_KEY",
      "SES_REGION",
    ].reduce(withoutVariable, realEnvExample);
    writeEnvExample([withoutMail, ...lines, ""].join("\n"));
  };

  it.runIf(hasResend)(
    "accepts MAIL_PROVIDER=resend with a key when a module brings Resend",
    () => {
      writeMail("SMTP_URL=", "MAIL_PROVIDER=resend", "RESEND_API_KEY=re_own");
      expect(checkEnvExample(root)).toEqual([]);
    },
  );

  it.runIf(hasResend)(
    "accepts RESEND_API_KEY alone when a module brings Resend",
    () => {
      writeMail("SMTP_URL=", "MAIL_PROVIDER=", "RESEND_API_KEY=re_own");
      expect(checkEnvExample(root)).toEqual([]);
    },
  );

  it.runIf(isModuleInstalled("mail-resend") && hasResend)(
    "still asks for the key of MAIL_PROVIDER=resend",
    () => {
      writeMail("SMTP_URL=", "MAIL_PROVIDER=resend", "RESEND_API_KEY=");
      expect(checkEnvExample(root)).toEqual([
        expect.stringMatching(/^\.env\.example: RESEND_API_KEY: \S/),
      ]);
    },
  );

  it.runIf(hasSes)(
    "accepts MAIL_PROVIDER=ses with a region when a module brings SES",
    () => {
      writeMail("SMTP_URL=", "MAIL_PROVIDER=ses", "SES_REGION=eu-west-1");
      expect(checkEnvExample(root)).toEqual([]);
    },
  );

  it.skipIf(knows("resend"))(
    "advises to add mail-resend when no module brings Resend",
    () => {
      writeMail("SMTP_URL=", "MAIL_PROVIDER=resend", "RESEND_API_KEY=re_own");
      expect(checkEnvExample(root)).toEqual([
        '.env.example: MAIL_PROVIDER: mail transport "resend" is provided by module "mail-resend"; run npx gato add mail-resend',
      ]);
    },
  );

  it.skipIf(knows("ses"))(
    "advises to add mail-ses when no module brings SES",
    () => {
      writeMail("SMTP_URL=", "MAIL_PROVIDER=ses", "SES_REGION=eu-west-1");
      expect(checkEnvExample(root)).toEqual([
        '.env.example: MAIL_PROVIDER: mail transport "ses" is provided by module "mail-ses"; run npx gato add mail-ses',
      ]);
    },
  );

  it.skipIf(!isModuleInstalled("api-keys"))(
    "validates module variables too: a valid core without API_KEY_PEPPER reports that variable",
    () => {
      writeEnvExample(
        [
          "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/wa",
          `BETTER_AUTH_SECRET=${"s".repeat(32)}`,
          "APP_URL=http://localhost:3000",
          "EMAIL_FROM=Gato Project <noreply@example.com>",
          `ENCRYPTION_MASTER_KEY=${"ab".repeat(32)}`,
          "REDIS_URL=redis://localhost:6379",
          "",
        ].join("\n"),
      );
      expect(checkEnvExample(root)).toEqual([
        expect.stringMatching(/^\.env\.example: API_KEY_PEPPER: \S/),
      ]);
    },
  );

  it.skipIf(!isModuleInstalled("encryption"))(
    "validates module variables too: .env.example without ENCRYPTION_MASTER_KEY reports that variable",
    () => {
      writeEnvExample(withoutVariable(realEnvExample, "ENCRYPTION_MASTER_KEY"));
      expect(checkEnvExample(root)).toEqual([
        expect.stringMatching(/^\.env\.example: ENCRYPTION_MASTER_KEY: \S/),
      ]);
    },
  );

  it.skipIf(!isModuleInstalled("jobs"))(
    "validates module variables too: .env.example without REDIS_URL reports that the jobs module needs it",
    () => {
      writeEnvExample(withoutVariable(realEnvExample, "REDIS_URL"));
      expect(checkEnvExample(root)).toEqual([
        ".env.example: REDIS_URL: REDIS_URL is required when the jobs module is enabled",
      ]);
    },
  );

  it.skipIf(!isModuleInstalled("storage"))(
    "validates module variables too: STORAGE_PROVIDER=s3 without S3_BUCKET reports that variable",
    () => {
      writeEnvExample(
        `${withoutVariable(withoutVariable(realEnvExample, "STORAGE_PROVIDER"), "S3_BUCKET")}\nSTORAGE_PROVIDER=s3\nS3_ENDPOINT=http://localhost:9000\nS3_ACCESS_KEY_ID=k\nS3_SECRET_ACCESS_KEY=s\n`,
      );
      expect(checkEnvExample(root)).toEqual([
        expect.stringMatching(/^\.env\.example: S3_BUCKET: \S/),
      ]);
    },
  );

  it("zdejmuje cudzysłowy z wartości przed walidacją", () => {
    writeEnvExample(
      `${withoutVariable(realEnvExample, "APP_URL")}\nAPP_URL="http://localhost:3000"\n`,
    );
    expect(checkEnvExample(root)).toEqual([]);
  });
});

describe(".env.example w repo", () => {
  it("przechodzi walidację środowiska z rejestrem modułów", () => {
    expect(checkEnvExample(repoRoot)).toEqual([]);
  });
});
