import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readSourceManifests } from "../../source/config.js";
import { moduleManifestSchema, stateSchema } from "../schema.js";

const BETTER_AUTH_MODELS = [
  "User",
  "Session",
  "Account",
  "Organization",
  "Member",
] as const;

const SCALAR_TYPES = [
  "String",
  "Boolean",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "DateTime",
  "Json",
  "Bytes",
] as const;

function manifestWith(
  relations: { model: string; field: string }[],
  name = "demo",
) {
  return {
    name,
    version: "1.0.0",
    description: name,
    schemaRelations: relations,
  };
}

function issuesOf(input: unknown) {
  const result = moduleManifestSchema.safeParse(input);
  if (result.success) {
    return [];
  }
  return result.error.issues.map((issue) => ({
    path: issue.path,
    message: issue.message,
  }));
}

function findRepoRoot(start: string): string {
  let dir = resolve(start);
  while (!(
    existsSync(join(dir, "gato/gato.json")) &&
    existsSync(join(dir, "packages/gato-cli/package.json"))
  )) {
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error("repository root not found");
    }
    dir = parent;
  }
  return dir;
}

describe("moduleManifestSchema: schemaRelations relation lines", () => {
  it.each([
    ["User", "profile UserProfile?"],
    ["User", "invoices Invoice[]"],
    ["Organization", "invoices Invoice[]"],
    ["User", 'uploadedFiles Upload[] @relation("UploadedBy")'],
    ["User", 'ownedProjects Project[] @relation(name: "ProjectOwner")'],
    ["Organization", 'billingProfile BillingProfile? @relation("Billing")'],
    ["Session", "deviceInfo SessionDevice?"],
    ["Account", "linkedTokens LinkedToken[]"],
    ["Member", "memberProfile MemberProfile?"],
  ])("accepts the relation line on %s: %s", (model, field) => {
    const parsed = moduleManifestSchema.parse(manifestWith([{ model, field }]));
    expect(parsed.schemaRelations).toEqual([{ model, field }]);
  });

  it.each([
    ["  profile UserProfile?  "],
    ["profile\tUserProfile?"],
    ["profile    UserProfile?"],
    ["invoices Invoice[] // invoices issued by the user"],
    ["invoices Invoice[]   //invoices"],
  ])("accepts the whitespace or trailing comment variant %j", (field) => {
    const parsed = moduleManifestSchema.parse(
      manifestWith([{ model: "User", field }]),
    );
    expect(parsed.schemaRelations).toEqual([{ model: "User", field }]);
  });

  it("keeps every relation line of a module with several targets", () => {
    const relations = [
      { model: "User", field: "createdApiKeys ApiKey[]" },
      { model: "Organization", field: "apiKeys ApiKey[]" },
      { model: "Organization", field: "dataKey OrganizationDataKey?" },
    ];
    expect(
      moduleManifestSchema.parse(manifestWith(relations)).schemaRelations,
    ).toEqual(relations);
  });

  it("still defaults schemaRelations to an empty list", () => {
    expect(
      moduleManifestSchema.parse({
        name: "demo",
        version: "1.0.0",
        description: "demo",
      }).schemaRelations,
    ).toEqual([]);
  });
});

describe("moduleManifestSchema: schemaRelations scalar lines are rejected", () => {
  it("rejects phone String? on User naming the module, the model and the line", () => {
    expect(
      issuesOf(manifestWith([{ model: "User", field: "phone String?" }])),
    ).toEqual([
      {
        path: ["schemaRelations", 0, "field"],
        message:
          'Module "demo": schemaRelations line "phone String?" on model User is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).',
      },
    ]);
  });

  it("rejects twoFactorEnabled Boolean @default(false) from the auth-2fa plan", () => {
    expect(
      issuesOf(
        manifestWith(
          [
            { model: "User", field: "twoFactor TwoFactor[]" },
            {
              model: "User",
              field: "twoFactorEnabled Boolean @default(false)",
            },
          ],
          "auth-2fa",
        ),
      ),
    ).toEqual([
      {
        path: ["schemaRelations", 1, "field"],
        message:
          'Module "auth-2fa": schemaRelations line "twoFactorEnabled Boolean @default(false)" on model User is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).',
      },
    ]);
  });

  it("rejects meta Json? on Organization", () => {
    expect(
      issuesOf(
        manifestWith([{ model: "Organization", field: "meta Json?" }], "crm"),
      ),
    ).toEqual([
      {
        path: ["schemaRelations", 0, "field"],
        message:
          'Module "crm": schemaRelations line "meta Json?" on model Organization is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).',
      },
    ]);
  });

  it("rejects the planned 2FA column with @map exactly as the plan wrote it", () => {
    const field =
      'twoFactorEnabled Boolean? @default(false) @map("two_factor_enabled")';
    expect(
      moduleManifestSchema.safeParse(
        manifestWith([{ model: "User", field }], "auth-2fa"),
      ).success,
    ).toBe(false);
  });

  it.each([
    ["phone String?"],
    ["loginCount Int @default(0)"],
    ["credits BigInt?"],
    ["score Float?"],
    ["balance Decimal?"],
    ["lastSeenAt DateTime?"],
    ["settings Json?"],
    ["avatar Bytes?"],
    ["tags String[]"],
    ["nickname String"],
    ['legacy Unsupported("circle")?'],
    ['phone String? @map("phone_number")'],
    ["phone String? @unique"],
    ["bio String? @db.Text"],
    ["  phone   String?  "],
    ["phone\tString?"],
    ["phone String? // contact number"],
  ])("rejects the scalar line %j on User", (field) => {
    expect(
      issuesOf(manifestWith([{ model: "User", field }])).map(
        (issue) => issue.path,
      ),
    ).toEqual([["schemaRelations", 0, "field"]]);
  });

  it.each(BETTER_AUTH_MODELS)(
    "rejects a scalar line on the better-auth model %s",
    (model) => {
      expect(
        issuesOf(manifestWith([{ model, field: "flag Boolean?" }])),
      ).toEqual([
        {
          path: ["schemaRelations", 0, "field"],
          message: `Module "demo": schemaRelations line "flag Boolean?" on model ${model} is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).`,
        },
      ]);
    },
  );

  it("rejects a relation line followed by an injected scalar line", () => {
    expect(
      issuesOf(
        manifestWith([
          { model: "User", field: "uploads Upload[]\n  phone String?" },
        ]),
      ).map((issue) => issue.path),
    ).toEqual([["schemaRelations", 0, "field"]]);
  });

  it("rejects a relation line with an injected carriage return line", () => {
    expect(
      moduleManifestSchema.safeParse(
        manifestWith([
          { model: "User", field: "uploads Upload[]\r  phone String?" },
        ]),
      ).success,
    ).toBe(false);
  });

  it("rejects two fields written on one line", () => {
    expect(
      moduleManifestSchema.safeParse(
        manifestWith([
          { model: "User", field: "uploads Upload[] phone String?" },
        ]),
      ).success,
    ).toBe(false);
  });

  it.each([
    ["owner User"],
    ["profile UserProfile"],
    ['owner Owner @relation("x", fields: [ownerId], references: [id])'],
    ['owner Owner? @relation("x", fields: [ownerId], references: [id])'],
    ["owner Owner? @relation(fields: [ownerId], references: [id])"],
    ['profile UserProfile? @map("profile")'],
    ["profile UserProfile? @unique"],
    ["profile UserProfile? @default(null)"],
  ])(
    "rejects %j, which needs a column or an attribute on the better-auth model",
    (field) => {
      expect(
        issuesOf(manifestWith([{ model: "User", field }])).map(
          (issue) => issue.path,
        ),
      ).toEqual([["schemaRelations", 0, "field"]]);
    },
  );

  it.each([["UserProfile?"], ["// profile UserProfile?"], ["   "]])(
    "rejects the line %j that declares no field",
    (field) => {
      expect(
        moduleManifestSchema.safeParse(manifestWith([{ model: "User", field }]))
          .success,
      ).toBe(false);
    },
  );

  it("reports each scalar line of a module separately", () => {
    expect(
      issuesOf(
        manifestWith([
          { model: "User", field: "phone String?" },
          { model: "User", field: "uploads Upload[]" },
          { model: "Organization", field: "vatId String?" },
        ]),
      ).map((issue) => issue.path),
    ).toEqual([
      ["schemaRelations", 0, "field"],
      ["schemaRelations", 2, "field"],
    ]);
  });

  it("rejects a project module with a scalar line when the state file is parsed", () => {
    const result = stateSchema.safeParse({
      kitVersion: "0.0.0",
      modules: {},
      projectModules: {
        billing: {
          manifest: manifestWith(
            [{ model: "User", field: "phone String?" }],
            "billing",
          ),
        },
      },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      'Module "billing": schemaRelations line "phone String?" on model User is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).',
    ]);
  });

  it("rejects an installed module with a scalar line when the state file is parsed", () => {
    expect(
      stateSchema.safeParse({
        kitVersion: "0.0.0",
        modules: {
          crm: {
            version: "1.0.0",
            manifest: manifestWith(
              [{ model: "Organization", field: "meta Json?" }],
              "crm",
            ),
            files: {},
          },
        },
      }).success,
    ).toBe(false);
  });
});

describe("moduleManifestSchema: schemaRelations properties", () => {
  const fieldName = fc.stringMatching(/^[a-z][A-Za-z0-9_]{0,15}$/);
  const modifier = fc.constantFrom("", "?", "[]");

  test.prop([
    fieldName,
    fc.constantFrom(...SCALAR_TYPES),
    modifier,
    fc.constantFrom(...BETTER_AUTH_MODELS),
  ])(
    "every scalar type with any modifier is rejected on every better-auth model",
    (name, type, mod, model) => {
      const field = `${name} ${type}${mod}`;
      expect(issuesOf(manifestWith([{ model, field }]))).toEqual([
        {
          path: ["schemaRelations", 0, "field"],
          message: `Module "demo": schemaRelations line "${field}" on model ${model} is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).`,
        },
      ]);
    },
  );

  test.prop([
    fieldName,
    fc.constantFrom(...SCALAR_TYPES),
    fc.constantFrom(
      " @default(0)",
      ' @map("legacy_column")',
      " @unique",
      " @updatedAt",
      " @db.Text",
    ),
  ])("a scalar type with an attribute is rejected", (name, type, attribute) => {
    expect(
      moduleManifestSchema.safeParse(
        manifestWith([
          { model: "User", field: `${name} ${type}?${attribute}` },
        ]),
      ).success,
    ).toBe(false);
  });

  test.prop([
    fieldName,
    fc
      .stringMatching(/^[A-Z][A-Za-z0-9_]{0,15}$/)
      .filter(
        (type) =>
          !(SCALAR_TYPES as readonly string[]).includes(type) &&
          type !== "Unsupported",
      ),
    fc.constantFrom("?", "[]"),
    fc.constantFrom(...BETTER_AUTH_MODELS),
  ])(
    "an optional or list relation to a model is accepted and kept verbatim",
    (name, type, mod, model) => {
      const field = `${name} ${type}${mod}`;
      expect(
        moduleManifestSchema.parse(manifestWith([{ model, field }]))
          .schemaRelations,
      ).toEqual([{ model, field }]);
    },
  );
});

describe("shipped module manifests", () => {
  it("every manifest in gato/modules still parses with its relation lines", async () => {
    const manifests = await readSourceManifests(
      findRepoRoot(import.meta.dirname),
    );
    const relations = manifests
      .filter((manifest) => manifest.schemaRelations.length > 0)
      .map((manifest) => [manifest.name, manifest.schemaRelations]);
    expect(relations).toEqual([
      [
        "api-keys",
        [
          { model: "User", field: "createdApiKeys ApiKey[]" },
          { model: "Organization", field: "apiKeys ApiKey[]" },
        ],
      ],
      [
        "audit-logs",
        [
          { model: "User", field: "auditLogs AuditLog[]" },
          { model: "Organization", field: "auditLogs AuditLog[]" },
          {
            model: "User",
            field:
              'accountAuditSubjectLogs AccountAuditLog[] @relation("AccountAuditSubject")',
          },
          {
            model: "User",
            field:
              'accountAuditActorLogs AccountAuditLog[] @relation("AccountAuditActor")',
          },
        ],
      ],
      [
        "catalog",
        [
          { model: "Organization", field: "catalogUnits CatalogUnit[]" },
          { model: "Organization", field: "catalogTaxRates TaxRate[]" },
          { model: "Organization", field: "catalogSettings CatalogSettings?" },
          { model: "Organization", field: "catalogProducts Product[]" },
          {
            model: "Organization",
            field: "catalogProductVariants ProductVariant[]",
          },
          { model: "Organization", field: "catalogPriceLists PriceList[]" },
          {
            model: "Organization",
            field: "catalogPriceListGroups PriceListGroup[]",
          },
          {
            model: "Organization",
            field: "catalogPriceListItems PriceListItem[]",
          },
          { model: "Organization", field: "catalogVariantCosts VariantCost[]" },
          {
            model: "Organization",
            field: "catalogProductMargins ProductMargin[]",
          },
          {
            model: "CompanyGroup",
            field: "catalogPriceLists PriceListGroup[]",
          },
        ],
      ],
      [
        "contacts",
        [
          { model: "Organization", field: "contactCompanies Company[]" },
          {
            model: "Organization",
            field: "contactCompanyGroups CompanyGroup[]",
          },
          { model: "Organization", field: "contactPeople Person[]" },
          {
            model: "Organization",
            field: "contactCompanyPeople CompanyPerson[]",
          },
          { model: "Organization", field: "contactEntries ContactEntry[]" },
          {
            model: "Organization",
            field: "contactFollowUpReasons FollowUpReason[]",
          },
          { model: "Organization", field: "contactFollowUps FollowUp[]" },
          { model: "User", field: "ownedCompanies Company[]" },
          { model: "User", field: "contactEntries ContactEntry[]" },
          {
            model: "User",
            field: 'assignedFollowUps FollowUp[] @relation("FollowUpAssignee")',
          },
          {
            model: "User",
            field: 'createdFollowUps FollowUp[] @relation("FollowUpAuthor")',
          },
          {
            model: "User",
            field: 'closedFollowUps FollowUp[] @relation("FollowUpCloser")',
          },
        ],
      ],
      [
        "encryption",
        [{ model: "Organization", field: "dataKey OrganizationDataKey?" }],
      ],
      [
        "feature-flags",
        [
          { model: "User", field: "updatedFlagValues FeatureFlagValue[]" },
          {
            model: "User",
            field:
              "updatedOrganizationFlagValues FeatureFlagOrganizationValue[]",
          },
          {
            model: "Organization",
            field: "featureFlagValues FeatureFlagOrganizationValue[]",
          },
        ],
      ],
      [
        "inquiries",
        [
          { model: "Organization", field: "inquiryForms InquiryForm[]" },
          { model: "Organization", field: "inquiries Inquiry[]" },
          { model: "User", field: "ownedInquiries Inquiry[]" },
          {
            model: "Organization",
            field: "inquirySettings InquirySettings?",
          },
          { model: "Company", field: "inquiries Inquiry[]" },
          { model: "Person", field: "inquiries Inquiry[]" },
        ],
      ],
      [
        "jobs",
        [
          { model: "Organization", field: "jobOutbox JobOutbox[]" },
          {
            model: "Organization",
            field: "jobOrganizationSlots JobOrganizationSlot[]",
          },
        ],
      ],
      [
        "legal",
        [
          {
            model: "User",
            field: "legalTermsAcceptances LegalTermsAcceptance[]",
          },
        ],
      ],
      [
        "mcp",
        [
          { model: "User", field: "oauthClients OauthClient[]" },
          { model: "User", field: "oauthRefreshTokens OauthRefreshToken[]" },
          { model: "User", field: "oauthAccessTokens OauthAccessToken[]" },
          { model: "User", field: "oauthConsents OauthConsent[]" },
          {
            model: "User",
            field: "mcpConnectSelections McpConnectSelection[]",
          },
          {
            model: "Organization",
            field: "mcpConnectSelections McpConnectSelection[]",
          },
          { model: "User", field: "mcpGrantActivities McpGrantActivity[]" },
          {
            model: "Organization",
            field: "mcpGrantActivities McpGrantActivity[]",
          },
        ],
      ],
      [
        "numbering",
        [
          {
            model: "Organization",
            field: "numberSequences NumberSequence[]",
          },
        ],
      ],
      [
        "quotes",
        [
          { model: "Organization", field: "quotes Quote[]" },
          { model: "Organization", field: "quoteVersions QuoteVersion[]" },
          { model: "Organization", field: "quoteItems QuoteItem[]" },
          { model: "Organization", field: "quoteAnswers QuoteAnswer[]" },
          { model: "Organization", field: "quoteSettings QuoteSettings?" },
          { model: "User", field: "ownedQuotes Quote[]" },
          {
            model: "User",
            field:
              'createdQuoteVersions QuoteVersion[] @relation("QuoteVersionCreator")',
          },
          {
            model: "User",
            field:
              'submittedQuoteVersions QuoteVersion[] @relation("QuoteVersionSubmitter")',
          },
          {
            model: "User",
            field:
              'recordedQuoteAnswers QuoteAnswer[] @relation("QuoteAnswerRecorder")',
          },
          { model: "Company", field: "quotes Quote[]" },
          { model: "Person", field: "quotes Quote[]" },
          { model: "ProductVariant", field: "quoteItems QuoteItem[]" },
          { model: "TaxRate", field: "quoteItems QuoteItem[]" },
        ],
      ],
      [
        "share-links",
        [
          {
            model: "User",
            field:
              'createdShareLinks ShareLink[] @relation("ShareLinkCreator")',
          },
          {
            model: "User",
            field:
              'revokedShareLinks ShareLink[] @relation("ShareLinkRevoker")',
          },
          { model: "Organization", field: "shareLinks ShareLink[]" },
          {
            model: "Organization",
            field: "shareLinkOpenings ShareLinkOpening[]",
          },
        ],
      ],
      [
        "uploads",
        [
          { model: "User", field: "uploads Upload[]" },
          { model: "Organization", field: "uploads Upload[]" },
        ],
      ],
      [
        "webhooks",
        [
          { model: "User", field: "createdWebhookEndpoints WebhookEndpoint[]" },
          {
            model: "User",
            field: "createdWebhookDeliveries WebhookDelivery[]",
          },
          {
            model: "Organization",
            field: "webhookEndpoints WebhookEndpoint[]",
          },
          { model: "Organization", field: "webhookEvents WebhookEvent[]" },
          {
            model: "Organization",
            field: "webhookDeliveries WebhookDelivery[]",
          },
          { model: "Organization", field: "webhookAttempts WebhookAttempt[]" },
        ],
      ],
      [
        "workflows",
        [
          { model: "Organization", field: "statusChanges StatusChange[]" },
          { model: "User", field: "statusChanges StatusChange[]" },
          {
            model: "Organization",
            field: "workflowMailSettings WorkflowMailSetting[]",
          },
          {
            model: "User",
            field: "workflowMailSettings WorkflowMailSetting[]",
          },
        ],
      ],
    ]);
  });
});
