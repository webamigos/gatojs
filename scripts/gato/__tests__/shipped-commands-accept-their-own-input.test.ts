// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { modules } from "@/modules.data.generated";
import type * as DefineCommandModule from "@/shared/lib/commands/define-command";
import type { CommandSchema } from "@/shared/lib/commands/define-command";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const { inputs } = vi.hoisted(() => ({
  inputs: new Map<string, unknown>(),
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));
vi.mock("@/env", () => ({ env: { TARGET_ENV: "production" } }));
vi.mock("@/shared/lib/commands/define-command", async (importOriginal) => {
  const original = await importOriginal<typeof DefineCommandModule>();
  return {
    ...original,
    defineCommand: (definition: { key: string; input: unknown }) => {
      inputs.set(definition.key, definition.input);
      return original.defineCommand(definition as never);
    },
  };
});

const UPPER_ID = "0190A000-0000-7000-8000-00000000000A";
const ID = "0190a000-0000-7000-8000-00000000000a";

const SHIPPED: Record<string, { input: unknown; output: unknown }> = {
  "account.update-name": {
    input: { name: " Ada Lovelace " },
    output: { name: "Ada Lovelace" },
  },
  "api-keys.create": {
    input: {
      name: " ERP ",
      scopes: ["organization:read"],
      expiresInDays: null,
      expiresOn: "2027-01-04",
    },
    output: {
      name: "ERP",
      scopes: ["organization:read"],
      expiresInDays: null,
      expiresOn: "2027-01-04",
    },
  },
  "api-keys.revoke": { input: { id: ID }, output: { id: ID } },
  "api-keys.delete": { input: { id: ID }, output: { id: ID } },
  "contacts.create-company": {
    input: {
      name: " Brightline ",
      country: "",
      city: " Leeds ",
      email: " Office@Example.com ",
      website: "example.com",
      ownerId: UPPER_ID,
    },
    output: {
      name: "Brightline",
      country: null,
      city: "Leeds",
      email: "office@example.com",
      website: "https://example.com",
      ownerId: ID,
    },
  },
  "contacts.update-company": {
    input: {
      id: UPPER_ID,
      version: "2027-01-01T10:00:00.000Z",
      identifierType: "other",
      identifierValue: " 5250000000 ",
      phone: " ",
    },
    output: {
      id: ID,
      version: "2027-01-01T10:00:00.000Z",
      identifierType: "other",
      identifierValue: "5250000000",
      phone: null,
    },
  },
  "contacts.archive-company": {
    input: { recordId: UPPER_ID, reason: "Closed", duplicateOfId: UPPER_ID },
    output: { recordId: ID, reason: "Closed", duplicateOfId: ID },
  },
  "contacts.restore-company": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "contacts.create-person": {
    input: {
      firstName: " Ada ",
      lastName: "",
      email: " Ada@Example.com ",
      phone: "",
      company: { id: UPPER_ID, jobTitle: " Buyer " },
    },
    output: {
      firstName: "Ada",
      lastName: null,
      email: "ada@example.com",
      phone: null,
      company: { id: ID, jobTitle: "Buyer" },
    },
  },
  "contacts.update-person": {
    input: {
      id: UPPER_ID,
      version: "2027-01-01T10:00:00.000Z",
      firstName: "",
      lastName: " Lovelace ",
      email: "",
      phone: " 123 ",
    },
    output: {
      id: ID,
      version: "2027-01-01T10:00:00.000Z",
      firstName: null,
      lastName: "Lovelace",
      email: null,
      phone: "123",
    },
  },
  "contacts.archive-person": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "contacts.restore-person": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "contacts.erase-person": {
    input: { id: UPPER_ID, typedName: " Lovelace " },
    output: { id: ID, typedName: "Lovelace" },
  },
  "contacts.add-entry": {
    input: {
      kind: "call",
      text: " Anna called ",
      occurredAt: "2027-03-01T10:00:00.000Z",
      companyId: UPPER_ID,
      personId: null,
      followUp: {
        dueOn: "2027-03-10",
        reasonId: UPPER_ID,
        note: " ",
        assigneeId: null,
      },
    },
    output: {
      kind: "call",
      text: "Anna called",
      occurredAt: "2027-03-01T10:00:00.000Z",
      companyId: ID,
      personId: null,
      followUp: {
        dueOn: "2027-03-10",
        reasonId: ID,
        note: null,
        assigneeId: null,
      },
    },
  },
  "contacts.update-entry": {
    input: {
      id: UPPER_ID,
      version: "2027-03-01T10:00:00.000Z",
      kind: "call",
      text: " Anna called ",
      occurredAt: "2027-03-01T10:00:00.000Z",
      companyId: UPPER_ID,
      personId: null,
    },
    output: {
      id: ID,
      version: "2027-03-01T10:00:00.000Z",
      kind: "call",
      text: "Anna called",
      occurredAt: "2027-03-01T10:00:00.000Z",
      companyId: ID,
      personId: null,
    },
  },
  "contacts.delete-entry": {
    input: { id: UPPER_ID, version: "2027-03-01T10:00:00.000Z" },
    output: { id: ID, version: "2027-03-01T10:00:00.000Z" },
  },
  "contacts.add-follow-up": {
    input: {
      dueOn: "2027-03-10",
      reasonId: UPPER_ID,
      note: " Ask about the quote ",
      assigneeId: UPPER_ID,
      companyId: UPPER_ID,
      personId: null,
    },
    output: {
      dueOn: "2027-03-10",
      reasonId: ID,
      note: "Ask about the quote",
      assigneeId: ID,
      companyId: ID,
      personId: null,
    },
  },
  "contacts.update-follow-up": {
    input: {
      id: UPPER_ID,
      version: "2027-03-01T10:00:00.000Z",
      dueOn: "2027-03-10",
      reasonId: null,
      note: " ",
      assigneeId: null,
    },
    output: {
      id: ID,
      version: "2027-03-01T10:00:00.000Z",
      dueOn: "2027-03-10",
      reasonId: null,
      note: null,
      assigneeId: null,
    },
  },
  "contacts.close-follow-up": {
    input: {
      id: UPPER_ID,
      version: "2027-03-01T10:00:00.000Z",
      outcome: "done",
      entry: { kind: "call", text: " Anna called " },
      next: { dueOn: "2027-03-20", note: "" },
    },
    output: {
      id: ID,
      version: "2027-03-01T10:00:00.000Z",
      outcome: "done",
      entry: { kind: "call", text: "Anna called" },
      next: { dueOn: "2027-03-20", note: null },
    },
  },
  "contacts.save-follow-up-reason": {
    input: { id: UPPER_ID, name: " No answer " },
    output: { id: ID, name: "No answer" },
  },
  "contacts.add-follow-up-reasons": {
    input: { names: [" No answer ", "Quote sent"] },
    output: { names: ["No answer", "Quote sent"] },
  },
  "contacts.delete-follow-up-reason": {
    input: { id: UPPER_ID },
    output: { id: ID },
  },
  "contacts.link-person": {
    input: { companyId: UPPER_ID, personId: UPPER_ID, jobTitle: " " },
    output: { companyId: ID, personId: ID, jobTitle: null },
  },
  "contacts.unlink-person": {
    input: { companyId: UPPER_ID, personId: UPPER_ID },
    output: { companyId: ID, personId: ID },
  },
  "contacts.set-primary-person": {
    input: { companyId: UPPER_ID, personId: null },
    output: { companyId: ID, personId: null },
  },
  "contacts.save-group": {
    input: { name: " Wholesale " },
    output: { name: "Wholesale" },
  },
  "contacts.delete-group": { input: { id: UPPER_ID }, output: { id: ID } },
  "catalog.save-unit": {
    input: { name: " metre ", quantityDigits: 2 },
    output: { name: "metre", quantityDigits: 2 },
  },
  "catalog.delete-unit": { input: { id: UPPER_ID }, output: { id: ID } },
  "catalog.save-tax-rate": {
    input: { name: " Standard ", percent: "20" },
    output: { name: "Standard", percent: "20" },
  },
  "catalog.archive-tax-rate": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "catalog.update-settings": {
    input: {
      version: null,
      currency: "EUR",
      defaultTaxRateId: UPPER_ID,
      defaultUnitId: null,
      defaultMinMarginPercent: "",
    },
    output: {
      version: null,
      currency: "EUR",
      defaultTaxRateId: ID,
      defaultUnitId: null,
      defaultMinMarginPercent: null,
    },
  },
  "catalog.create-product": {
    input: {
      name: " Cable ",
      description: " ",
      unitId: UPPER_ID,
      taxRateId: UPPER_ID,
      variants: [{ code: " CAB-6 ", name: "" }],
    },
    output: {
      name: "Cable",
      description: null,
      unitId: ID,
      taxRateId: ID,
      variants: [{ code: "CAB-6", name: null }],
    },
  },
  "catalog.update-product": {
    input: {
      id: UPPER_ID,
      version: "2027-01-01T10:00:00.000Z",
      name: " Cable ",
      description: " Copper ",
      unitId: UPPER_ID,
      taxRateId: UPPER_ID,
      variants: [{ id: UPPER_ID, code: " CAB-6 ", name: null }],
    },
    output: {
      id: ID,
      version: "2027-01-01T10:00:00.000Z",
      name: "Cable",
      description: "Copper",
      unitId: ID,
      taxRateId: ID,
      variants: [{ id: ID, code: "CAB-6", name: null }],
    },
  },
  "catalog.archive-product": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "catalog.restore-product": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "catalog.archive-variant": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "catalog.restore-variant": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "share-links.revoke": { input: { id: UPPER_ID }, output: { id: ID } },
  "catalog.save-price-list": {
    input: {
      name: " Wholesale ",
      currency: "EUR",
      forEveryone: false,
      groupIds: [UPPER_ID],
      validFrom: "2027-01-01",
      validTo: null,
    },
    output: {
      name: "Wholesale",
      currency: "EUR",
      forEveryone: false,
      groupIds: [ID],
      validFrom: "2027-01-01",
      validTo: null,
    },
  },
  "catalog.set-prices": {
    input: {
      priceListId: UPPER_ID,
      version: "2027-01-01T10:00:00.000Z",
      variants: [
        {
          variantId: UPPER_ID,
          steps: [{ minQuantity: "0", unitPrice: "1.25" }],
        },
      ],
    },
    output: {
      priceListId: ID,
      version: "2027-01-01T10:00:00.000Z",
      variants: [
        { variantId: ID, steps: [{ minQuantity: "0", unitPrice: "1.25" }] },
      ],
    },
  },
  "catalog.archive-price-list": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "catalog.restore-price-list": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "catalog.set-costs": {
    input: {
      productId: UPPER_ID,
      version: null,
      minMarginPercent: "",
      variants: [{ variantId: UPPER_ID, cost: "1.50" }],
    },
    output: {
      productId: ID,
      version: null,
      minMarginPercent: null,
      variants: [{ variantId: ID, cost: "1.5" }],
    },
  },
  "inquiries.create-form": {
    input: {
      title: " Website ",
      introduction: "",
      consentText: " I agree ",
      locale: "en",
      nameField: "off",
      phoneField: "optional",
      companyField: "required",
      isConfirmationOn: false,
      notifiedUserIds: [UPPER_ID, ID],
    },
    output: {
      title: "Website",
      introduction: null,
      consentText: "I agree",
      locale: "en",
      nameField: "off",
      phoneField: "optional",
      companyField: "required",
      isConfirmationOn: false,
      notifiedUserIds: [ID],
    },
  },
  "inquiries.update-form": {
    input: {
      id: UPPER_ID,
      version: "2027-03-01T10:00:00.000Z",
      title: " Website ",
      introduction: " Hello ",
      consentText: " ",
      locale: "en",
      nameField: "required",
      phoneField: "off",
      companyField: "optional",
      isConfirmationOn: true,
      notifiedUserIds: [],
    },
    output: {
      id: ID,
      version: "2027-03-01T10:00:00.000Z",
      title: "Website",
      introduction: "Hello",
      consentText: null,
      locale: "en",
      nameField: "required",
      phoneField: "off",
      companyField: "optional",
      isConfirmationOn: true,
      notifiedUserIds: [],
    },
  },
  "inquiries.change-form-address": {
    input: { id: UPPER_ID },
    output: { id: ID },
  },
  "inquiries.close-form": { input: { id: UPPER_ID }, output: { id: ID } },
  "inquiries.open-form": { input: { id: UPPER_ID }, output: { id: ID } },
  "inquiries.change-status": {
    input: {
      recordId: UPPER_ID,
      transition: "finish",
      from: "new",
      values: { result: "answered" },
    },
    output: {
      recordId: ID,
      transition: "finish",
      from: "new",
      values: { result: "answered" },
    },
  },
  "inquiries.assign": {
    input: { id: UPPER_ID, ownerId: UPPER_ID },
    output: { id: ID, ownerId: ID },
  },
  "inquiries.save-note": {
    input: { id: UPPER_ID, note: " Call on Monday ", noteBefore: "" },
    output: { id: ID, note: "Call on Monday", noteBefore: null },
  },
  "inquiries.link-contact": {
    input: { id: UPPER_ID, personId: UPPER_ID, companyId: UPPER_ID },
    output: { id: ID, personId: ID, companyId: ID },
  },
  "inquiries.create-contact": {
    input: {
      id: UPPER_ID,
      firstName: " Anna ",
      lastName: "",
      email: " Anna@Northwind.Example ",
      phone: " ",
      company: { kind: "existing", id: UPPER_ID },
    },
    output: {
      id: ID,
      firstName: "Anna",
      lastName: null,
      email: "anna@northwind.example",
      phone: null,
      company: { kind: "existing", id: ID },
    },
  },
  "inquiries.update-settings": {
    input: { version: "2027-03-01T10:00:00.000Z", keepMonths: 24 },
    output: { version: "2027-03-01T10:00:00.000Z", keepMonths: 24 },
  },
  "quotes.close-links": {
    input: { versionId: UPPER_ID },
    output: { versionId: ID },
  },
  "quotes.create-link": {
    input: { versionId: UPPER_ID },
    output: { versionId: ID },
  },
  "quotes.create-version": {
    input: { versionId: UPPER_ID },
    output: { versionId: ID },
  },
  "quotes.record-answer": {
    input: {
      versionId: UPPER_ID,
      answer: "accepted",
      day: "2027-03-01",
      firstName: " Anna ",
      lastName: "Nowak",
      comment: "",
    },
    output: {
      versionId: ID,
      answer: "accepted",
      day: "2027-03-01",
      firstName: "Anna",
      lastName: "Nowak",
      comment: null,
    },
  },
  "quotes.send": {
    input: { versionId: UPPER_ID, version: "2027-03-01T10:00:00.000Z" },
    output: { versionId: ID, version: "2027-03-01T10:00:00.000Z" },
  },
  "quotes.change-status": {
    input: {
      recordId: UPPER_ID,
      transition: "return",
      from: "pending_approval",
      reason: " Too much ",
      version: "2027-03-01T10:00:00.000Z",
    },
    output: {
      recordId: ID,
      transition: "return",
      from: "pending_approval",
      reason: "Too much",
      version: "2027-03-01T10:00:00.000Z",
    },
  },
  "quotes.create-quote": {
    input: {
      companyId: UPPER_ID,
      personId: null,
      ownerId: UPPER_ID,
      currency: "EUR",
      validUntil: "2027-04-01",
      introduction: " Hello ",
      terms: "",
      internalNote: null,
      items: [
        { variantId: UPPER_ID, quantity: "2.50", discountPercent: "10.0" },
        {
          variantId: null,
          code: "",
          name: " Delivery ",
          description: "",
          unitName: " pcs ",
          quantity: "1",
          unitPrice: "20.00",
          discountPercent: "0",
          taxRateId: UPPER_ID,
        },
      ],
    },
    output: {
      companyId: ID,
      personId: null,
      ownerId: ID,
      currency: "EUR",
      validUntil: "2027-04-01",
      introduction: "Hello",
      terms: null,
      internalNote: null,
      items: [
        { variantId: ID, quantity: "2.5", discountPercent: "10" },
        {
          variantId: null,
          code: null,
          name: "Delivery",
          description: null,
          unitName: "pcs",
          quantity: "1",
          unitPrice: "20",
          discountPercent: "0",
          taxRateId: ID,
        },
      ],
    },
  },
  "quotes.update-draft": {
    input: {
      versionId: UPPER_ID,
      version: "2027-01-01T10:00:00.000Z",
      companyId: UPPER_ID,
      personId: UPPER_ID,
      ownerId: null,
      currency: "EUR",
      validUntil: "2027-04-01",
      introduction: null,
      terms: " Net 14 ",
      internalNote: null,
      items: [
        {
          variantId: UPPER_ID,
          quantity: "1",
          discountPercent: "0",
          unitPrice: "5.10",
        },
      ],
    },
    output: {
      versionId: ID,
      version: "2027-01-01T10:00:00.000Z",
      companyId: ID,
      personId: ID,
      ownerId: null,
      currency: "EUR",
      validUntil: "2027-04-01",
      introduction: null,
      terms: "Net 14",
      internalNote: null,
      items: [
        {
          variantId: ID,
          quantity: "1",
          discountPercent: "0",
          unitPrice: "5.1",
        },
      ],
    },
  },
  "quotes.archive-quote": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "quotes.restore-quote": {
    input: { recordId: UPPER_ID, reason: "Closed" },
    output: { recordId: ID, reason: "Closed" },
  },
  "quotes.update-settings": {
    input: {
      version: null,
      approvalsOn: true,
      maxDiscountPercent: "10.0",
      validForDays: 30,
      linkDaysAfterEnd: 90,
      consentText: { en: " I accept ", pl: "" },
    },
    output: {
      version: null,
      approvalsOn: true,
      maxDiscountPercent: "10",
      validForDays: 30,
      linkDaysAfterEnd: 90,
      consentText: { en: "I accept", pl: null },
    },
  },
  "feature-flags.set-app-value": {
    input: {
      key: "projects.ai-summary",
      state: "off-for-everybody",
      note: " costs too much ",
    },
    output: {
      key: "projects.ai-summary",
      state: "off-for-everybody",
      note: "costs too much",
    },
  },
  "feature-flags.set-organization-value": {
    input: {
      key: "projects.ai-summary",
      targetOrganizationId: UPPER_ID,
      value: "on",
      note: " pilot ",
    },
    output: {
      key: "projects.ai-summary",
      targetOrganizationId: ID,
      value: "on",
      note: "pilot",
    },
  },
  "feature-flags.remove-flag-values": {
    input: { key: "projects.old-export" },
    output: { key: "projects.old-export" },
  },
  "jobs.retry": {
    input: { job: "mail.send", jobId: "42" },
    output: { job: "mail.send", jobId: "42" },
  },
  "jobs.run-now": {
    input: { scheduleId: "nightly" },
    output: { scheduleId: "nightly" },
  },
  "mcp.disconnect": {
    input: { clientId: "client-1" },
    output: { clientId: "client-1" },
  },
  "organizations.update-timezone": {
    input: { timezone: "Europe/Warsaw" },
    output: { timezone: "Europe/Warsaw" },
  },
  "organizations.resend-invitation": {
    input: { invitationId: UPPER_ID },
    output: { invitationId: ID },
  },
  "uploads.delete": { input: { id: ID }, output: { id: ID } },
  "users.invite": {
    input: { name: " Ada ", email: " Ada@Example.com " },
    output: { name: "Ada", email: "ada@example.com", role: "member" },
  },
  "users.ban": {
    input: { userId: UPPER_ID, reason: " spam " },
    output: { userId: ID, reason: "spam", duration: "indefinite" },
  },
  "users.unban": { input: { userId: UPPER_ID }, output: { userId: ID } },
  "users.set-role": {
    input: { userId: UPPER_ID, role: "admin" },
    output: { userId: ID, role: "admin" },
  },
  "users.send-password-reset": {
    input: { userId: UPPER_ID },
    output: { userId: ID },
  },
  "users.revoke-sessions": {
    input: { userId: UPPER_ID },
    output: { userId: ID },
  },
  "users.remove": { input: { userId: UPPER_ID }, output: { userId: ID } },
  "users.start-impersonation": {
    input: { userId: UPPER_ID, reason: " ticket 7 " },
    output: { userId: ID, reason: "ticket 7" },
  },
  "users.set-organization-role": {
    input: { userId: UPPER_ID, role: "member" },
    output: { userId: ID, role: "member" },
  },
  "users.reset-two-factor": {
    input: { userId: UPPER_ID },
    output: { userId: ID },
  },
  "webhooks.create-endpoint": {
    input: {
      url: " https://HOOKS.example.com. ",
      description: " ERP ",
      events: ["organizations.member-added"],
    },
    output: {
      url: "https://hooks.example.com/",
      description: "ERP",
      events: ["organizations.member-added"],
    },
  },
  "webhooks.update-endpoint": {
    input: { id: UPPER_ID, url: "https://hooks.example.com:443/a b" },
    output: { id: ID, url: "https://hooks.example.com/a%20b" },
  },
  "webhooks.set-endpoint-enabled": {
    input: { id: UPPER_ID, enabled: false },
    output: { id: ID, enabled: false },
  },
  "webhooks.rotate-secret": { input: { id: UPPER_ID }, output: { id: ID } },
  "webhooks.delete-endpoint": { input: { id: UPPER_ID }, output: { id: ID } },
  "webhooks.resend-delivery": {
    input: { deliveryId: UPPER_ID },
    output: { deliveryId: ID },
  },
  "webhooks.send-test": { input: { id: UPPER_ID }, output: { id: ID } },
  "workflows.set-waiting-mail": {
    input: { enabled: false },
    output: { enabled: false },
  },
};

function inputOf(key: string): CommandSchema {
  return inputs.get(key) as CommandSchema;
}

function acceptedTwice(key: string, input: Record<string, unknown>) {
  const first = inputOf(key).safeParse(input);
  fc.pre(first.success);
  return { first: first.data, second: inputOf(key).safeParse(first.data).data };
}

const padding = fc.constantFrom("", " ", "\t", "\u00a0 ", "\ufeff", "\u3000");
const text = fc
  .tuple(
    padding,
    fc.string({ unit: "grapheme", minLength: 1, maxLength: 40 }),
    padding,
  )
  .map((parts) => parts.join(""));
const address = fc
  .tuple(
    padding,
    fc.constantFrom("https://", "HTTPS://", "https:\\\\", "https:/"),
    fc.constantFrom(
      "Hooks.Example.com",
      "hooks.example.com.",
      "hooks%2Eexample.com",
      "\u017c\u00f3\u0142w.example.com",
      "hooks\u3002example\uff0ecom",
      "134744072",
      "[2001:4860:4860:0:0:0:0:8888]",
    ),
    fc.constantFrom("", ":443", ":08443"),
    fc.constantFrom("", "/", "/a/../b/%2e%2E/", "?", "/\\"),
    fc.string({ unit: "grapheme", maxLength: 20 }),
  )
  .map((parts) => parts.join(""));

beforeAll(async () => {
  await Promise.all(
    Object.values(
      import.meta.glob([
        "/src/features/*/services/commands/*.ts",
        "!/src/features/*/services/commands/*.test.ts",
      ]),
    ).map((load) => load()),
  );
}, 60_000);

describe("the input of every command GatoJS ships", () => {
  it("has a sample here for each declared command", () => {
    const declared = (modules as readonly ModuleDef[]).flatMap(
      ({ commands }) => commands ?? [],
    );

    expect(Object.keys(SHIPPED).sort()).toEqual([...declared].sort());
    expect([...inputs.keys()].sort()).toEqual([...declared].sort());
  });

  it.each(Object.entries(SHIPPED))(
    "%s accepts its own output unchanged",
    (key, { input, output }) => {
      expect(inputOf(key).parse(input)).toStrictEqual(output);
      expect(inputOf(key).parse(output)).toStrictEqual(output);
    },
  );
});

describe("the normalizing fields of the shipped commands", () => {
  test.prop([text])("a name is the same after a second parse", (name) => {
    const { first, second } = acceptedTwice("account.update-name", { name });

    expect(second).toStrictEqual(first);
  });

  test.prop([fc.emailAddress(), padding, fc.boolean()])(
    "an email is the same after a second parse",
    (email, space, upper) => {
      const { first, second } = acceptedTwice("users.invite", {
        name: "Ada",
        email: `${space}${upper ? email.toUpperCase() : email}${space}`,
      });

      expect(second).toStrictEqual(first);
    },
  );

  test.prop([text])("a reason is the same after a second parse", (reason) => {
    const { first, second } = acceptedTwice("users.ban", {
      userId: ID,
      reason,
    });

    expect(second).toStrictEqual(first);
  });

  test.prop([address, text], { numRuns: 1000 })(
    "a webhook address and description are the same after a second parse",
    (url, description) => {
      const { first, second } = acceptedTwice("webhooks.update-endpoint", {
        id: ID,
        url,
        description,
      });

      expect(second).toStrictEqual(first);
    },
  );
});
