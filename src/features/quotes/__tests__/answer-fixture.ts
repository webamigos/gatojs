import { setTimeout as pause } from "node:timers/promises";
import { expect } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { answerQuote } from "../services/commands/answer-quote";
import { recordAnswerCommand } from "../services/commands/record-answer-command";
import type { ApprovalWorld } from "./approval-fixture";
import { linkFor, seedForCustomer } from "./customer-fixture";
import { linksTo } from "./send-fixture";

function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const ALREADY_ACCEPTED = refused(
  "quotes.already-accepted",
  "The customer has already accepted this quote",
);
export const ALREADY_REJECTED = refused(
  "quotes.already-rejected",
  "This quote was already rejected",
);
export const OUTDATED = refused(
  "quotes.outdated",
  "This quote is outdated. Ask for the new version",
);
export const EXPIRED = refused(
  "quotes.expired",
  "The quote is no longer valid. Ask for a new one",
);
export const LINK_CLOSED = refused(
  "quotes.link-closed",
  "This link does not work. Ask the person who sent it for a new one",
);
export const TOO_MANY_ATTEMPTS = refused(
  "quotes.too-many-attempts",
  "Too many attempts. Try again in a minute",
);
export const ANSWER_NOT_SAVED = refused(
  "quotes.answer-not-saved",
  "The answer could not be saved. Try again",
);

export const ENGLISH_CONSENT =
  "I accept this quote. I confirm that I may do it for the company.";
export const POLISH_CONSENT =
  "Akceptuję tę ofertę. Potwierdzam, że mogę to zrobić w imieniu firmy.";

export const PERSONAL = /Ewa|Adamska|ewa@|Too expensive|Northwind|Nowak/;

export interface SharedQuote {
  id: string;
  versionId: string;
  token: string;
  linkId: string;
}

export function savedOn(answeredOn: string) {
  return { success: true, data: { answeredOn } };
}

export async function seedShared(
  world: ApprovalWorld,
  version: Parameters<typeof seedForCustomer>[1] = {},
  quote: Parameters<typeof seedForCustomer>[2] = {},
): Promise<SharedQuote> {
  const seeded = await seedForCustomer(world, version, quote);
  const token = await linkFor(world.orgA, seeded.versionId);
  const [link] = await linksTo(seeded.versionId);
  return { ...seeded, token, linkId: link?.id ?? "" };
}

export function accept({ token }: { token: string }, fields: object = {}) {
  return answerQuote({
    token,
    locale: "en",
    answer: "accepted",
    firstName: "Ewa",
    lastName: "Adamska",
    email: "ewa@northwind.example",
    consent: true,
    ...fields,
  });
}

export function reject({ token }: { token: string }, fields: object = {}) {
  return answerQuote({
    token,
    locale: "en",
    answer: "rejected",
    comment: "Too expensive",
    ...fields,
  });
}

export function record(
  { versionId }: { versionId: string },
  fields: object = {},
  confirmation?: unknown,
) {
  return recordAnswerCommand(
    {
      versionId,
      answer: "accepted",
      day: "2027-03-01",
      firstName: "Ewa",
      lastName: "Adamska",
      comment: null,
      ...fields,
    },
    confirmation,
  );
}

export function recordRejection(
  quote: { versionId: string },
  fields: object = {},
  confirmation?: unknown,
) {
  return record(
    quote,
    { answer: "rejected", firstName: null, lastName: null, ...fields },
    confirmation,
  );
}

export function storedAnswers(quoteId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.quoteAnswer.findMany({
      where: { quoteId },
      orderBy: { id: "asc" },
    }),
  );
}

export function historyRows(versionId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.statusChange.findMany({
      where: { recordId: versionId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  );
}

export async function seedNewerDraft(
  { orgA }: ApprovalWorld,
  quoteId: string,
): Promise<string> {
  return withoutTenantScope("test seed", async () => {
    const { id } = await prisma.quoteVersion.create({
      data: {
        organizationId: orgA,
        quoteId,
        quoteNumber: "Q/1/2027",
        versionNumber: 8,
        status: "draft",
        validUntil: new Date("2027-04-30T00:00:00.000Z"),
        net: "1",
        tax: "0",
        gross: "1",
      },
    });
    await prisma.quote.updateMany({
      where: { id: quoteId, organizationId: orgA },
      data: { currentVersionId: id },
    });
    return id;
  });
}

const ASLEEP_SECONDS = 1.5;
const FALLING_ASLEEP_MS = 10_000;
const LONGER_THAN_A_FREE_WRITE_MS = 500;

// WHY: an answer that sleeps in the middle of its transaction holds every lock it took, so a
// closing that does not wait for it ends first.
export async function slowDownAnswers(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION slow_quote_answer() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN PERFORM pg_sleep(${ASLEEP_SECONDS}); RETURN NEW; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER slow_quote_answer BEFORE INSERT ON quote_answers
     FOR EACH ROW EXECUTE FUNCTION slow_quote_answer()`,
  );
}

export async function dropSlowAnswers(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS slow_quote_answer() CASCADE",
  );
}

async function untilAnAnswerSleeps(): Promise<void> {
  const deadline = performance.now() + FALLING_ASLEEP_MS;
  while (performance.now() < deadline) {
    const rows = await withoutTenantScope("test: waiting", () =>
      prisma.$queryRawUnsafe<{ asleep: number }[]>(
        `SELECT count(*)::int AS asleep FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event = 'PgSleep'`,
      ),
    );
    if (rows[0]?.asleep === 1) {
      return;
    }
    await pause(10);
  }
  throw new Error("No answer was saved in the meantime");
}

export async function whileAnswering<A, B>(
  answering: () => Promise<A>,
  closing: () => Promise<B>,
): Promise<[A, B]> {
  const answer = answering();
  await Promise.race([untilAnAnswerSleeps(), answer]);
  let isClosed = false;
  const closed = closing().finally(() => {
    isClosed = true;
  });
  await pause(LONGER_THAN_A_FREE_WRITE_MS);
  expect(isClosed).toBe(false);
  return Promise.all([answer, closed]);
}
