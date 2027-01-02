import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: { quotes: { enabled: false } },
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { archiveQuoteCommand } from "../services/commands/archive-quote-command";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { restoreQuoteCommand } from "../services/commands/restore-quote-command";
import { sendQuoteCommand } from "../services/commands/send-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { updateSettingsCommand } from "../services/commands/update-settings-command";
import { getMarginsQuery } from "../services/queries/get-margins-query";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import {
  createQuotesWorld,
  PAGE_NOT_FOUND,
  quoteInput,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedQuote,
  signInAs,
  storedQuotes,
  type QuotesWorld,
} from "./quotes-fixture";
import { seedLinkTo } from "./send-fixture";

let world: QuotesWorld;
let quote: { id: string; versionId: string };
let approved: { id: string; versionId: string };
let sent: { id: string; versionId: string };

beforeEach(async () => {
  world = await createQuotesWorld();
  quote = await seedQuote(world.orgA, world.own, "Q/1/2026");
  approved = await seedQuote(world.orgA, world.own, "Q/2/2026", {
    version: { status: "approved" },
  });
  sent = await seedQuote(world.orgA, world.own, "Q/3/2026", {
    version: { status: "sent", sentAt: SAVED_AT },
  });
  await seedLinkTo(world.orgA, sent.versionId);
  await signInAs(world.olga, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the quotes turned off", () => {
  it.each<[string, () => Promise<{ success: boolean }>]>([
    ["createQuote", () => createQuoteCommand(quoteInput(world.own))],
    [
      "updateDraft",
      () =>
        updateDraftCommand({
          ...quoteInput(world.own),
          versionId: quote.versionId,
          version: SAVED_VERSION,
        }),
    ],
    [
      "changeStatus",
      () =>
        changeStatusCommand({
          recordId: quote.versionId,
          transition: "submit",
          from: "draft",
          version: SAVED_VERSION,
        }),
    ],
    [
      "sendQuote",
      () =>
        sendQuoteCommand({
          versionId: approved.versionId,
          version: SAVED_VERSION,
        }),
    ],
    ["createLink", () => createLinkCommand({ versionId: sent.versionId })],
    ["closeLinks", () => closeLinksCommand({ versionId: sent.versionId })],
    ["archiveQuote", () => archiveQuoteCommand({ recordId: quote.id })],
    ["restoreQuote", () => restoreQuoteCommand({ recordId: quote.id })],
    [
      "updateSettings",
      () =>
        updateSettingsCommand({
          version: null,
          approvalsOn: false,
          maxDiscountPercent: "10",
          validForDays: 30,
          linkDaysAfterEnd: 90,
          consentText: {},
        }),
    ],
  ])("refuse %s and write nothing", async (_name, attempt) => {
    const before = await storedQuotes();

    expect(await attempt()).toEqual(SAVE_FAILED);
    expect(await storedQuotes()).toEqual(before);
  });

  it("show nothing to an owner", async () => {
    await expect(listQuotesQuery({})).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(getQuoteQuery(quote.id)).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(getSettingsQuery()).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(getMarginsQuery(quote.id)).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
    await expect(getStatusChangesQuery(quote.id)).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
  });
});
