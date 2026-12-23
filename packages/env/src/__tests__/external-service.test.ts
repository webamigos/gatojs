import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  checkEnv,
  EXAMPLE_SERVICE_SECRET,
  externalServiceEnvSchema,
  formatEnvReport,
  parseEnv,
  readExternalServiceEnv,
  type EnvIssue,
  type EnvSource,
} from "../index";

const SECRET_A = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
const SECRET_B = "whsec_AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=";
const EXAMPLE_SECRET = "whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtY2hhbmdlbWU=";
const SECRET_OF_31_BYTES = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ==";
const NON_CANONICAL_SECRET_A =
  "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQF=";

const BASE_URL = "http://reports:8000/api";

const SECRET_FORMAT_MESSAGE = "must be whsec_ followed by base64 of 32 bytes";
const URL_PARTS_MESSAGE = "must not contain user info, a query or a fragment";
const EXAMPLE_REFUSED_MESSAGE =
  "must not be the .env.example value in staging or production";

const validCore = {
  DATABASE_URL: "postgresql://localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

function withUserInfo(userInfo: string): string {
  return ["http://", userInfo, "@", "reports"].join("");
}

function issuesOf(source: EnvSource): EnvIssue[] {
  const result = externalServiceEnvSchema("REPORTS").safeParse(source);
  return result.success
    ? []
    : result.error.issues.map(({ path, message }) => ({
        name: path.join("."),
        message,
      }));
}

function outcomeOf(run: () => unknown): string {
  try {
    run();
    return "returned";
  } catch (error) {
    return `threw ${String(error)}`;
  }
}

describe("externalServiceEnvSchema: a complete or absent service", () => {
  it("a URL and a secret pass", () => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
      }),
    ).toEqual([]);
  });

  it("a URL, a secret and a different previous secret pass", () => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
        REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_B,
      }),
    ).toEqual([]);
  });

  it("no variable set passes", () => {
    expect(issuesOf({})).toEqual([]);
  });

  it.each(["", "  "])("all three variables set to %j pass", (blank) => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: blank,
        REPORTS_SERVICE_SECRET: blank,
        REPORTS_SERVICE_PREVIOUS_SECRET: blank,
      }),
    ).toEqual([]);
  });

  it.each(["", "  "])("a previous secret of %j counts as not set", (blank) => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
        REPORTS_SERVICE_PREVIOUS_SECRET: blank,
      }),
    ).toEqual([]);
  });
});

describe("externalServiceEnvSchema: a half-configured service", () => {
  it.each([undefined, "", "  "])(
    "a URL with the secret %j names the missing secret",
    (secret) => {
      expect(
        issuesOf({
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: secret,
        }),
      ).toEqual([
        {
          name: "REPORTS_SERVICE_URL",
          message:
            "REPORTS service is half-configured: REPORTS_SERVICE_URL, REPORTS_SERVICE_SECRET must all be set or all be omitted (missing: REPORTS_SERVICE_SECRET)",
        },
      ]);
    },
  );

  it("a secret without a URL names the missing URL", () => {
    expect(issuesOf({ REPORTS_SERVICE_SECRET: SECRET_A })).toEqual([
      {
        name: "REPORTS_SERVICE_URL",
        message:
          "REPORTS service is half-configured: REPORTS_SERVICE_URL, REPORTS_SERVICE_SECRET must all be set or all be omitted (missing: REPORTS_SERVICE_URL)",
      },
    ]);
  });

  it.each([undefined, "", "  "])(
    "a previous secret with the current secret %j needs the current one",
    (secret) => {
      expect(
        issuesOf({
          REPORTS_SERVICE_SECRET: secret,
          REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_B,
        }),
      ).toEqual([
        {
          name: "REPORTS_SERVICE_PREVIOUS_SECRET",
          message: "needs REPORTS_SERVICE_SECRET",
        },
      ]);
    },
  );
});

describe("externalServiceEnvSchema: a URL and a previous secret only", () => {
  it("gives exactly the half-configured issue", () => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_B,
      }),
    ).toEqual([
      {
        name: "REPORTS_SERVICE_URL",
        message:
          "REPORTS service is half-configured: REPORTS_SERVICE_URL, REPORTS_SERVICE_SECRET must all be set or all be omitted (missing: REPORTS_SERVICE_SECRET)",
      },
    ]);
  });
});

describe("externalServiceEnvSchema: the base URL", () => {
  it.each([
    "http://localhost:8000",
    "http://10.0.0.5:8000",
    "https://reports.example.com",
  ])("%j passes without a network check", (url) => {
    expect(
      issuesOf({ REPORTS_SERVICE_URL: url, REPORTS_SERVICE_SECRET: SECRET_A }),
    ).toEqual([]);
  });

  it.each(["ftp://reports", "reports:8000", "not a url"])(
    "%j is refused on the URL variable",
    (url) => {
      const names = issuesOf({
        REPORTS_SERVICE_URL: url,
        REPORTS_SERVICE_SECRET: SECRET_A,
      }).map(({ name }) => name);

      expect([...new Set(names)]).toEqual(["REPORTS_SERVICE_URL"]);
    },
  );

  it.each([
    ["a user and a password", withUserInfo("user:pw")],
    ["a user only", withUserInfo("user")],
    ["a password only", withUserInfo(":pw")],
    ["a query", "http://reports?x=1"],
    ["a fragment", "http://reports#x"],
    ["a bare trailing question mark", "http://reports?"],
    ["a bare trailing hash", "http://reports#"],
  ])("a URL with %s is refused", (_part, url) => {
    expect(
      issuesOf({ REPORTS_SERVICE_URL: url, REPORTS_SERVICE_SECRET: SECRET_A }),
    ).toEqual([{ name: "REPORTS_SERVICE_URL", message: URL_PARTS_MESSAGE }]);
  });
});

const malformedSecrets: [string, string][] = [
  ["no prefix", "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE="],
  [
    "an upper-case prefix",
    "WHSEC_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
  ],
  [
    "text before the prefix",
    "xwhsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
  ],
  ["only the prefix", "whsec_"],
  ["24 bytes", "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEB"],
  ["31 bytes", SECRET_OF_31_BYTES],
  ["33 bytes", "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEB"],
  [
    "a character outside base64",
    "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBA*E=",
  ],
  [
    "an extra character outside base64",
    "whsec_AQEBAQEBAQEBAQEBAQEB*AQEBAQEBAQEBAQEBAQEBAQE=",
  ],
  [
    "the URL-safe alphabet",
    "whsec_-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_v7-_s=",
  ],
  ["no padding", "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE"],
  [
    "a trailing line break",
    "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=\n",
  ],
  ["a non-canonical spelling", NON_CANONICAL_SECRET_A],
];

describe("externalServiceEnvSchema: the secret format", () => {
  it("a secret with + and / from the base64 alphabet passes", () => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET:
          "whsec_+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/v7+/s=",
      }),
    ).toEqual([]);
  });

  it.each(malformedSecrets)(
    "a secret with %s is refused without printing it",
    (_defect, secret) => {
      expect(
        issuesOf({
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: secret,
        }),
      ).toEqual([
        { name: "REPORTS_SERVICE_SECRET", message: SECRET_FORMAT_MESSAGE },
      ]);
    },
  );

  it.each(malformedSecrets)(
    "a previous secret with %s is refused without printing it",
    (_defect, secret) => {
      expect(
        issuesOf({
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: SECRET_B,
          REPORTS_SERVICE_PREVIOUS_SECRET: secret,
        }),
      ).toEqual([
        {
          name: "REPORTS_SERVICE_PREVIOUS_SECRET",
          message: SECRET_FORMAT_MESSAGE,
        },
      ]);
    },
  );

  test.prop([fc.uint8Array({ minLength: 32, maxLength: 32 })])(
    "whsec_ with the base64 of any 32 bytes passes",
    (bytes) => {
      expect(
        issuesOf({
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: `whsec_${Buffer.from(bytes).toString("base64")}`,
        }),
      ).toEqual([]);
    },
  );

  test.prop([
    fc.oneof(
      fc.uint8Array({ maxLength: 31 }),
      fc.uint8Array({ minLength: 33, maxLength: 96 }),
    ),
  ])("whsec_ with the base64 of any other length is refused", (bytes) => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: `whsec_${Buffer.from(bytes).toString("base64")}`,
      }),
    ).toEqual([
      { name: "REPORTS_SERVICE_SECRET", message: SECRET_FORMAT_MESSAGE },
    ]);
  });

  test.prop([
    fc.constantFrom(..."BCDFGHJKLNOPRSTVWXZabdefhijlmnpqrtuvxyz1235679+/"),
  ])("a last character with unused bits set is refused", (lastCharacter) => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: `whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ${lastCharacter}=`,
      }),
    ).toEqual([
      { name: "REPORTS_SERVICE_SECRET", message: SECRET_FORMAT_MESSAGE },
    ]);
  });
});

describe("externalServiceEnvSchema: the example secret", () => {
  it("the exported example is the .env.example value", () => {
    expect(EXAMPLE_SERVICE_SECRET).toBe(
      "whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtY2hhbmdlbWU=",
    );
  });

  const refusingEnvironments: EnvSource[] = [
    { TARGET_ENV: "production" },
    { TARGET_ENV: "staging" },
    { TARGET_ENV: " Production " },
    { TARGET_ENV: "staging", NODE_ENV: "development" },
    { NODE_ENV: "production" },
  ];

  it.each(refusingEnvironments)("%j refuses it as the secret", (target) => {
    expect(
      issuesOf({
        ...target,
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: EXAMPLE_SECRET,
      }),
    ).toEqual([
      { name: "REPORTS_SERVICE_SECRET", message: EXAMPLE_REFUSED_MESSAGE },
    ]);
  });

  it.each(refusingEnvironments)(
    "%j refuses it as the previous secret",
    (target) => {
      expect(
        issuesOf({
          ...target,
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: SECRET_A,
          REPORTS_SERVICE_PREVIOUS_SECRET: EXAMPLE_SECRET,
        }),
      ).toEqual([
        {
          name: "REPORTS_SERVICE_PREVIOUS_SECRET",
          message: EXAMPLE_REFUSED_MESSAGE,
        },
      ]);
    },
  );

  it.each<EnvSource>([
    { TARGET_ENV: "local" },
    { TARGET_ENV: "test" },
    { TARGET_ENV: "local", NODE_ENV: "production" },
    {},
  ])("%j accepts it as either secret", (target) => {
    expect(
      issuesOf({
        ...target,
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: EXAMPLE_SECRET,
      }),
    ).toEqual([]);
    expect(
      issuesOf({
        ...target,
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
        REPORTS_SERVICE_PREVIOUS_SECRET: EXAMPLE_SECRET,
      }),
    ).toEqual([]);
  });

  it.each(["production", "staging"])(
    "TARGET_ENV=%s accepts other secrets",
    (targetEnv) => {
      expect(
        issuesOf({
          TARGET_ENV: targetEnv,
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: SECRET_A,
          REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_B,
        }),
      ).toEqual([]);
    },
  );
});

describe("externalServiceEnvSchema: rotation", () => {
  it("a previous secret equal to the current one is refused", () => {
    expect(
      issuesOf({
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
        REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_A,
      }),
    ).toEqual([
      {
        name: "REPORTS_SERVICE_PREVIOUS_SECRET",
        message: "must differ from REPORTS_SERVICE_SECRET",
      },
    ]);
  });
});

describe("externalServiceEnvSchema: the service name", () => {
  it.each([
    ["reports", "external service name must be upper snake case: reports"],
    ["Reports", "external service name must be upper snake case: Reports"],
    [
      "REPORTS-V2",
      "external service name must be upper snake case: REPORTS-V2",
    ],
    [
      "REPORTS V2",
      "external service name must be upper snake case: REPORTS V2",
    ],
    ["", "external service name must be upper snake case: "],
    ["_REPORTS", "external service name must be upper snake case: _REPORTS"],
    ["REPORTS_", "external service name must be upper snake case: REPORTS_"],
    [
      "REPORTS__X",
      "external service name must be upper snake case: REPORTS__X",
    ],
    ["1REPORTS", "external service name must be upper snake case: 1REPORTS"],
  ])("%j throws", (name, message) => {
    expect(() => externalServiceEnvSchema(name)).toThrow(new Error(message));
  });

  it("a name of several words validates its own variables", () => {
    const result = externalServiceEnvSchema("SALES_REPORTS").safeParse({
      SALES_REPORTS_SERVICE_URL: BASE_URL,
      SALES_REPORTS_SERVICE_SECRET: "whsec_",
    });

    expect(result.error?.issues).toMatchObject([
      {
        path: ["SALES_REPORTS_SERVICE_SECRET"],
        message: SECRET_FORMAT_MESSAGE,
      },
    ]);
  });
});

describe("readExternalServiceEnv", () => {
  it("a URL and a secret are returned without a previousSecret key", () => {
    expect(
      readExternalServiceEnv("REPORTS", {
        REPORTS_SERVICE_URL: "http://reports:8000/api",
        REPORTS_SERVICE_SECRET:
          "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
      }),
    ).toStrictEqual({
      url: "http://reports:8000/api",
      secret: "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
    });
  });

  it.each(["", "  "])(
    "a previous secret of %j adds no previousSecret key",
    (blank) => {
      expect(
        readExternalServiceEnv("REPORTS", {
          REPORTS_SERVICE_URL: BASE_URL,
          REPORTS_SERVICE_SECRET: SECRET_A,
          REPORTS_SERVICE_PREVIOUS_SECRET: blank,
        }),
      ).toStrictEqual({ url: BASE_URL, secret: SECRET_A });
    },
  );

  it("a previous secret is returned as previousSecret", () => {
    expect(
      readExternalServiceEnv("REPORTS", {
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
        REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_B,
      }),
    ).toStrictEqual({
      url: BASE_URL,
      secret: SECRET_A,
      previousSecret: SECRET_B,
    });
  });

  it.each([undefined, "", "  "])(
    "all three variables set to %j give null",
    (value) => {
      expect(
        readExternalServiceEnv("REPORTS", {
          REPORTS_SERVICE_URL: value,
          REPORTS_SERVICE_SECRET: value,
          REPORTS_SERVICE_PREVIOUS_SECRET: value,
        }),
      ).toBeNull();
    },
  );

  it("only the URL set gives null", () => {
    expect(
      readExternalServiceEnv("REPORTS", { REPORTS_SERVICE_URL: BASE_URL }),
    ).toBeNull();
  });

  it("only the secret set gives null", () => {
    expect(
      readExternalServiceEnv("REPORTS", { REPORTS_SERVICE_SECRET: SECRET_A }),
    ).toBeNull();
  });

  it("the URL is returned without surrounding spaces", () => {
    expect(
      readExternalServiceEnv("REPORTS", {
        REPORTS_SERVICE_URL: "  http://reports:8000/api  ",
        REPORTS_SERVICE_SECRET: SECRET_A,
      }),
    ).toStrictEqual({ url: "http://reports:8000/api", secret: SECRET_A });
  });

  it.each([
    ["reports", "external service name must be upper snake case: reports"],
    ["", "external service name must be upper snake case: "],
    ["_REPORTS", "external service name must be upper snake case: _REPORTS"],
    ["REPORTS_", "external service name must be upper snake case: REPORTS_"],
    [
      "REPORTS__X",
      "external service name must be upper snake case: REPORTS__X",
    ],
    ["1REPORTS", "external service name must be upper snake case: 1REPORTS"],
  ])("the name %j throws", (name, message) => {
    expect(() => readExternalServiceEnv(name, {})).toThrow(new Error(message));
  });

  it("each service reads only its own variables", () => {
    const source = {
      REPORTS_SERVICE_URL: BASE_URL,
      REPORTS_SERVICE_SECRET: SECRET_A,
    };

    expect(readExternalServiceEnv("BILLING", source)).toBeNull();
    expect(
      readExternalServiceEnv("BILLING", {
        ...source,
        BILLING_SERVICE_URL: "https://billing.example.com",
        BILLING_SERVICE_SECRET: SECRET_B,
      }),
    ).toStrictEqual({ url: "https://billing.example.com", secret: SECRET_B });
  });
});

describe("two services next to the core schema", () => {
  const twoServices = {
    ...validCore,
    REPORTS_SERVICE_URL: BASE_URL,
    REPORTS_SERVICE_SECRET: SECRET_A,
    BILLING_SERVICE_URL: "https://billing.example.com",
    BILLING_SERVICE_SECRET: SECRET_B,
  };

  it("both valid → the core values are unchanged", () => {
    const result = checkEnv(twoServices, [
      externalServiceEnvSchema("REPORTS"),
      externalServiceEnvSchema("BILLING"),
    ]);

    expect(result).toMatchObject({
      ok: true,
      env: {
        DATABASE_URL: "postgresql://localhost:5432/wa",
        BETTER_AUTH_SECRET: "ssssssssssssssssssssssssssssssss",
        APP_URL: "http://localhost:3000",
        EMAIL_FROM: "Gato Project <noreply@example.com>",
        NODE_ENV: "development",
        TARGET_ENV: "local",
      },
    });
  });

  it("a TARGET_ENV that the core schema normalizes still merges", () => {
    expect(
      checkEnv({ ...twoServices, TARGET_ENV: " Staging " }, [
        externalServiceEnvSchema("REPORTS"),
        externalServiceEnvSchema("BILLING"),
      ]),
    ).toMatchObject({ ok: true, env: { TARGET_ENV: "staging" } });
  });

  it("both invalid → an issue for each service", () => {
    const result = checkEnv(
      {
        ...twoServices,
        REPORTS_SERVICE_SECRET: SECRET_OF_31_BYTES,
        BILLING_SERVICE_URL: "https://billing.example.com?x=1",
      },
      [
        externalServiceEnvSchema("REPORTS"),
        externalServiceEnvSchema("BILLING"),
      ],
    );

    expect(result).toEqual({
      ok: false,
      issues: [
        { name: "REPORTS_SERVICE_SECRET", message: SECRET_FORMAT_MESSAGE },
        { name: "BILLING_SERVICE_URL", message: URL_PARTS_MESSAGE },
      ],
    });
  });
});

describe("no message or thrown error contains a secret", () => {
  const badSources: [string, EnvSource][] = [
    [
      "malformed secrets",
      {
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_OF_31_BYTES,
        REPORTS_SERVICE_PREVIOUS_SECRET: NON_CANONICAL_SECRET_A,
      },
    ],
    [
      "equal secrets",
      {
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: SECRET_A,
        REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_A,
      },
    ],
    ["a secret without a URL", { REPORTS_SERVICE_SECRET: SECRET_A }],
    [
      "a previous secret without a secret",
      { REPORTS_SERVICE_PREVIOUS_SECRET: SECRET_B },
    ],
    [
      "the example secret in staging",
      {
        TARGET_ENV: "staging",
        REPORTS_SERVICE_URL: BASE_URL,
        REPORTS_SERVICE_SECRET: EXAMPLE_SECRET,
      },
    ],
    [
      "secrets inside the URL",
      {
        REPORTS_SERVICE_URL: `${withUserInfo("user:hunter2")}?key=${SECRET_B}`,
        REPORTS_SERVICE_SECRET: SECRET_A,
      },
    ],
    [
      "secrets inside a URL with a wrong scheme",
      {
        REPORTS_SERVICE_URL: ["ftp://user", ":hunter2", "@reports"].join(""),
        REPORTS_SERVICE_SECRET: SECRET_A,
      },
    ],
  ];

  it.each(badSources)("%s: the startup error and report", (_case, source) => {
    const schemas = [externalServiceEnvSchema("REPORTS")];
    const fullSource = { ...validCore, ...source };
    const result = checkEnv(fullSource, schemas);
    const report = result.ok ? "passed" : formatEnvReport(result.issues);
    const thrown = outcomeOf(() => parseEnv(fullSource, schemas));

    expect(report).toMatch(/^Invalid environment variables \(\d+\):/);
    expect(thrown).toMatch(/^threw Error: Invalid environment variables: /);
    expect(`${report}\n${thrown}`).not.toMatch(
      /whsec_[A-Za-z0-9]|AQEBAQ|AgICAg|ZGV2LW|hunter2/,
    );
  });

  it.each(badSources)("%s: readExternalServiceEnv", (_case, source) => {
    const outcome = outcomeOf(() => readExternalServiceEnv("REPORTS", source));

    expect(outcome).not.toContain("TypeError");
    expect(outcome).not.toMatch(
      /whsec_[A-Za-z0-9]|AQEBAQ|AgICAg|ZGV2LW|hunter2/,
    );
  });
});
