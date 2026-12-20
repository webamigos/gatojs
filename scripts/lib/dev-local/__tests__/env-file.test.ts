import { fc, test } from "@fast-check/vitest";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyComposeProjectName,
  applyPortKeys,
  prepareEnv,
  writeComposeProjectName,
} from "../env-file";

const base =
  "DATABASE_URL=postgresql://localhost:5432/gato_project\nSMTP_URL=smtp://localhost:1025\n";
const basePorts = {
  DB_PORT: 5470,
  MAILPIT_SMTP_PORT: 1045,
  MAILPIT_UI_PORT: 8045,
};
const baseResult =
  "DATABASE_URL=postgresql://localhost:5470/gato_project\nSMTP_URL=smtp://localhost:1045\nDB_PORT=5470\nMAILPIT_UI_PORT=8045\nMAILPIT_SMTP_PORT=1045\n";

describe("applyPortKeys", () => {
  it("rewrites URL ports in place and appends missing port keys in fixed order", () => {
    expect(applyPortKeys(base, basePorts)).toBe(baseResult);
  });

  it("is idempotent", () => {
    expect(applyPortKeys(applyPortKeys(base, basePorts), basePorts)).toBe(
      baseResult,
    );
  });

  it("leaves comments, blanks, other keys and APP_URL untouched", () => {
    const text =
      "# comment\nBETTER_AUTH_SECRET=abc=def\n\nAPP_URL=http://localhost:3000\n";
    expect(applyPortKeys(text, { DB_PORT: 5470 })).toBe(
      `${text}DB_PORT=5470\n`,
    );
  });

  it("keeps a remote host", () => {
    const text = "DATABASE_URL=postgresql://db.example.com:5432/x\n";
    expect(applyPortKeys(text, { DB_PORT: 5470 })).toBe(
      `${text}DB_PORT=5470\n`,
    );
  });

  it("rewrites a 127.0.0.1 host", () => {
    expect(
      applyPortKeys("DATABASE_URL=postgresql://127.0.0.1:5432/x\n", {
        DB_PORT: 5470,
      }),
    ).toBe("DATABASE_URL=postgresql://127.0.0.1:5470/x\nDB_PORT=5470\n");
  });

  it("replaces an existing port key without duplicating it", () => {
    expect(applyPortKeys("A=1\nDB_PORT=5432\nB=2\n", { DB_PORT: 5470 })).toBe(
      "A=1\nDB_PORT=5470\nB=2\n",
    );
  });

  it("keeps quotes around a rewritten URL", () => {
    expect(
      applyPortKeys('REDIS_URL="redis://localhost:6379"\n', {
        REDIS_PORT: 6390,
      }),
    ).toBe('REDIS_URL="redis://localhost:6390"\nREDIS_PORT=6390\n');
  });

  it("keeps credentials in a rewritten URL", () => {
    expect(
      applyPortKeys("REDIS_URL=redis://:secret@localhost:6379\n", {
        REDIS_PORT: 6390,
      }),
    ).toBe("REDIS_URL=redis://:secret@localhost:6390\nREDIS_PORT=6390\n");
  });

  it("rewrites S3_ENDPOINT", () => {
    expect(
      applyPortKeys("S3_ENDPOINT=http://localhost:9000\n", {
        MINIO_PORT: 9020,
      }),
    ).toBe("S3_ENDPOINT=http://localhost:9020\nMINIO_PORT=9020\n");
  });

  it("keeps CRLF line endings", () => {
    expect(
      applyPortKeys("SMTP_URL=smtp://localhost:1025\r\nA=1\r\n", {
        MAILPIT_SMTP_PORT: 1045,
      }),
    ).toBe(
      "SMTP_URL=smtp://localhost:1045\r\nA=1\r\nMAILPIT_SMTP_PORT=1045\r\n",
    );
  });

  it("adds a trailing newline only when a key is appended", () => {
    expect(applyPortKeys("A=1", { DB_PORT: 5470 })).toBe("A=1\nDB_PORT=5470\n");
    expect(applyPortKeys("DB_PORT=5432", { DB_PORT: 5470 })).toBe(
      "DB_PORT=5470",
    );
  });

  it("does not touch a port key that is not in the ports", () => {
    expect(applyPortKeys("REDIS_PORT=6379\nA=1\n", { DB_PORT: 5470 })).toBe(
      "REDIS_PORT=6379\nA=1\nDB_PORT=5470\n",
    );
  });

  const portNumber = fc.integer({ min: 1, max: 65535 });
  const line = fc.constantFrom(
    "# note",
    "",
    "OTHER_A=1",
    "OTHER_B=a=b",
    "APP_URL=http://localhost:3000",
    "DATABASE_URL=postgresql://localhost:5432/x",
    "DATABASE_URL=postgresql://db.example.com:5432/x",
    "SMTP_URL=smtp://localhost:1025",
    "DB_PORT=5432",
  );
  const text = fc
    .array(line, { maxLength: 8 })
    .map((lines) => lines.map((l) => `${l}\n`).join(""));

  test.prop([text, portNumber, portNumber])(
    "is idempotent and keeps other lines for any text",
    (input, db, smtp) => {
      const ports = { DB_PORT: db, MAILPIT_SMTP_PORT: smtp };
      const once = applyPortKeys(input, ports);
      expect(applyPortKeys(once, ports)).toBe(once);
      const others = (value: string) =>
        value.split("\n").filter((l) => /^(# |OTHER_|APP_URL|$)/.test(l));
      expect(others(once).filter((l) => l !== "")).toEqual(
        others(input).filter((l) => l !== ""),
      );
      expect(once.split("\n").filter((l) => l.startsWith("DB_PORT="))).toEqual([
        `DB_PORT=${db}`,
      ]);
    },
  );
});

describe("applyPortKeys hosts, line endings and edge cases", () => {
  it.each([
    ["postgresql://localhost:5432/x", "postgresql://localhost:5470/x"],
    ["postgresql://localhost:5432/x", "postgresql://localhost:5470/x"],
    ["postgresql://127.0.0.1:5432/x", "postgresql://127.0.0.1:5470/x"],
    [
      "postgresql://mylocalhost.com:5432/x",
      "postgresql://mylocalhost.com:5432/x",
    ],
    ["postgresql://127.0.0.10:5432/x", "postgresql://127.0.0.10:5432/x"],
    [
      "postgresql://db.example.com:5432/localhost:1",
      "postgresql://db.example.com:5432/localhost:1",
    ],
    ["postgresql://localhost/x", "postgresql://localhost/x"],
  ])("DATABASE_URL %s", (value, expected) => {
    expect(
      applyPortKeys(`DATABASE_URL=${value}\nDB_PORT=5470\n`, { DB_PORT: 5470 }),
    ).toBe(`DATABASE_URL=${expected}\nDB_PORT=5470\n`);
  });

  it("keeps CRLF on rewritten and appended lines and stays idempotent", () => {
    const input =
      "DATABASE_URL=postgresql://localhost:5432/x\r\nDB_PORT=5432\r\nA=1";
    const expected =
      "DATABASE_URL=postgresql://localhost:5470/x\r\nDB_PORT=5470\r\nA=1\r\nMAILPIT_UI_PORT=8045\r\n";
    const ports = { DB_PORT: 5470, MAILPIT_UI_PORT: 8045 };
    const once = applyPortKeys(input, ports);
    expect(once).toBe(expected);
    expect(applyPortKeys(once, ports)).toBe(expected);
  });

  it("collapses duplicate port keys to one", () => {
    expect(applyPortKeys("DB_PORT=1\nDB_PORT=2\n", { DB_PORT: 5470 })).toBe(
      "DB_PORT=5470\n",
    );
  });

  it("keeps lines without an equals sign", () => {
    expect(applyPortKeys("junk\nA=1\n", { DB_PORT: 5470 })).toBe(
      "junk\nA=1\nDB_PORT=5470\n",
    );
  });

  it("writes only the appended keys for empty text", () => {
    expect(applyPortKeys("", { DB_PORT: 5470 })).toBe("DB_PORT=5470\n");
  });

  it("changes nothing when no ports are given", () => {
    expect(
      applyPortKeys("DATABASE_URL=postgresql://localhost:5432/x\n", {}),
    ).toBe("DATABASE_URL=postgresql://localhost:5432/x\n");
  });

  it("leaves a URL untouched when its port key is not given", () => {
    expect(
      applyPortKeys("REDIS_URL=redis://localhost:6379\n", { DB_PORT: 5470 }),
    ).toBe("REDIS_URL=redis://localhost:6379\nDB_PORT=5470\n");
  });
});

describe("applyPortKeys userinfo in database URLs", () => {
  const userInfo = ["app", "pw"].join(":");

  it("keeps credentials on a rewritten local URL", () => {
    expect(
      applyPortKeys(
        `DATABASE_URL=postgresql://${userInfo}@localhost:5432/x\n`,
        {
          DB_PORT: 5470,
        },
      ),
    ).toBe(
      `DATABASE_URL=postgresql://${userInfo}@localhost:5470/x\nDB_PORT=5470\n`,
    );
  });

  it("keeps a remote URL with credentials unchanged", () => {
    const line = `DATABASE_URL=postgresql://${userInfo}@db.example.com:5432/x\n`;
    expect(applyPortKeys(line, { DB_PORT: 5470 })).toBe(
      `${line}DB_PORT=5470\n`,
    );
  });
});

describe("prepareEnv", () => {
  const makeRoot = () => mkdtempSync(join(tmpdir(), "dev-local-"));

  it("creates .env from .env.example with the port keys and leaves a second run identical", () => {
    const root = makeRoot();
    mkdirSync(join(root, ".gato"));
    writeFileSync(join(root, ".env.example"), base);
    prepareEnv(root, basePorts);
    const first = readFileSync(join(root, ".env"), "utf8");
    expect(first).toBe(baseResult);
    prepareEnv(root, basePorts);
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(first);
  });

  it("rewrites an existing .env instead of recreating it", () => {
    const root = makeRoot();
    writeFileSync(join(root, ".env.example"), "FROM_EXAMPLE=1\n");
    writeFileSync(join(root, ".env"), "MINE=1\n");
    prepareEnv(root, { DB_PORT: 5470 });
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(
      "MINE=1\nDB_PORT=5470\n",
    );
  });

  it("throws when neither .env nor .env.example exists", () => {
    expect(() => prepareEnv(makeRoot(), { DB_PORT: 5470 })).toThrow(
      ".env.example not found: run the command from the project root",
    );
  });

  it("copies .env.example unchanged when no ports are given", () => {
    const root = makeRoot();
    writeFileSync(join(root, ".env.example"), "A=1\n# c\nB=2");
    prepareEnv(root, {});
    expect(readFileSync(join(root, ".env"), "utf8")).toBe("A=1\n# c\nB=2");
  });

  it("does not read .env.example when .env exists", () => {
    const root = makeRoot();
    writeFileSync(join(root, ".env"), "MINE=1\n");
    prepareEnv(root, {});
    expect(readFileSync(join(root, ".env"), "utf8")).toBe("MINE=1\n");
  });

  it("does not overwrite .env with the example", () => {
    const root = makeRoot();
    writeFileSync(join(root, ".env.example"), "EXAMPLE=1\n");
    writeFileSync(join(root, ".env"), "MINE=1\nDB_PORT=5470\n");
    prepareEnv(root, { DB_PORT: 5470 });
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(
      "MINE=1\nDB_PORT=5470\n",
    );
  });
});

describe("applyComposeProjectName", () => {
  it("appends the line to text that ends with a newline", () => {
    expect(applyComposeProjectName("A=1\n", "acme-local")).toBe(
      "A=1\nCOMPOSE_PROJECT_NAME=acme-local\n",
    );
  });

  it("adds a separator before the line when the text has no trailing newline", () => {
    expect(applyComposeProjectName("A=1", "acme-local")).toBe(
      "A=1\nCOMPOSE_PROJECT_NAME=acme-local\n",
    );
  });

  it("writes only the line for empty text", () => {
    expect(applyComposeProjectName("", "acme-local")).toBe(
      "COMPOSE_PROJECT_NAME=acme-local\n",
    );
  });

  it("appends with CRLF to CRLF text", () => {
    expect(applyComposeProjectName("A=1\r\nB=2\r\n", "acme-local")).toBe(
      "A=1\r\nB=2\r\nCOMPOSE_PROJECT_NAME=acme-local\r\n",
    );
    expect(applyComposeProjectName("A=1\r\nB=2", "acme-local")).toBe(
      "A=1\r\nB=2\r\nCOMPOSE_PROJECT_NAME=acme-local\r\n",
    );
  });

  it("keeps CRLF on a replaced line", () => {
    expect(
      applyComposeProjectName(
        "A=1\r\nCOMPOSE_PROJECT_NAME=\r\nB=2\r\n",
        "acme-local",
      ),
    ).toBe("A=1\r\nCOMPOSE_PROJECT_NAME=acme-local\r\nB=2\r\n");
  });

  it("replaces an existing empty line in place and keeps other lines in order", () => {
    expect(
      applyComposeProjectName(
        "A=1\nCOMPOSE_PROJECT_NAME=\nB=2\n",
        "acme-local",
      ),
    ).toBe("A=1\nCOMPOSE_PROJECT_NAME=acme-local\nB=2\n");
  });

  it("replaces an existing line in text without a trailing newline", () => {
    expect(
      applyComposeProjectName("A=1\nCOMPOSE_PROJECT_NAME=old", "acme-local"),
    ).toBe("A=1\nCOMPOSE_PROJECT_NAME=acme-local");
  });

  it("collapses duplicate lines to one at the first position", () => {
    expect(
      applyComposeProjectName(
        "COMPOSE_PROJECT_NAME=a\nA=1\nCOMPOSE_PROJECT_NAME=b\nB=2\n",
        "acme-local",
      ),
    ).toBe("COMPOSE_PROJECT_NAME=acme-local\nA=1\nB=2\n");
  });

  it("does not touch a longer key or a commented line", () => {
    expect(
      applyComposeProjectName(
        "MY_COMPOSE_PROJECT_NAME=x\n# COMPOSE_PROJECT_NAME=x\n",
        "acme-local",
      ),
    ).toBe(
      "MY_COMPOSE_PROJECT_NAME=x\n# COMPOSE_PROJECT_NAME=x\nCOMPOSE_PROJECT_NAME=acme-local\n",
    );
  });

  const projectName = fc.stringMatching(/^[a-z0-9][a-z0-9_-]{0,20}$/);
  const envLine = fc.constantFrom(
    "# note",
    "",
    "A=1",
    "COMPOSE_PROJECT_NAME=",
    "COMPOSE_PROJECT_NAME=other",
    "MY_COMPOSE_PROJECT_NAME=x",
    "# COMPOSE_PROJECT_NAME=x",
  );
  const envText = fc
    .tuple(fc.array(envLine, { maxLength: 8 }), fc.constantFrom("\n", "\r\n"))
    .map(([lines, eol]) => lines.map((l) => `${l}${eol}`).join(""));

  test.prop([envText, projectName])(
    "is idempotent and leaves exactly one COMPOSE_PROJECT_NAME line",
    (input, name) => {
      const once = applyComposeProjectName(input, name);
      expect(applyComposeProjectName(once, name)).toBe(once);
      expect(
        once
          .split(/\r?\n/)
          .filter((l) => l.startsWith("COMPOSE_PROJECT_NAME=")),
      ).toEqual([`COMPOSE_PROJECT_NAME=${name}`]);
    },
  );
});

describe("writeComposeProjectName", () => {
  const makeRoot = () => mkdtempSync(join(tmpdir(), "dev-local-"));

  it("writes the name into .env", () => {
    const root = makeRoot();
    writeFileSync(join(root, ".env"), "A=1\nCOMPOSE_PROJECT_NAME=\n");
    writeComposeProjectName(root, "acme-local");
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(
      "A=1\nCOMPOSE_PROJECT_NAME=acme-local\n",
    );
  });

  it("does not write .env when the name is already there", () => {
    const root = makeRoot();
    const envPath = join(root, ".env");
    writeFileSync(envPath, "A=1\nCOMPOSE_PROJECT_NAME=acme-local\n");
    chmodSync(envPath, 0o444);
    expect(() => writeComposeProjectName(root, "acme-local")).not.toThrow();
    expect(readFileSync(envPath, "utf8")).toBe(
      "A=1\nCOMPOSE_PROJECT_NAME=acme-local\n",
    );
  });
});
