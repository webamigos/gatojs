// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  check,
  IMPORT_LINK,
  IMPORT_PRISMA,
  IMPORT_QUERY,
  lines,
  PAGE,
  pageWith,
  QUERY,
  QUERY_SOURCE,
  REQUEST,
} from "./public-pages.fixture";

const PAGE_THROUGH_READ_QUOTE =
  "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through readQuote outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.";

describe("a reader used by a public page", () => {
  const READ_OUTSIDE = pageWith(
    [IMPORT_QUERY],
    "  const quote = await readQuote(token);",
    "  return <p>{quote?.id}</p>;",
  );

  it.each([
    ["a function", QUERY_SOURCE],
    [
      "an arrow function",
      lines(
        IMPORT_PRISMA,
        "export const readQuote = async (id: string) => prisma.quote.findFirst({ where: { id } });",
      ),
    ],
    [
      "a cached function",
      lines(
        'import { cache } from "react";',
        IMPORT_PRISMA,
        "export const readQuote = cache(async (id: string) => prisma.quote.findFirst({ where: { id } }));",
      ),
    ],
  ])("as an imported query, %s, is named", (_name, source) => {
    expect(check({ [PAGE]: READ_OUTSIDE, [QUERY]: source })).toEqual([
      PAGE_THROUGH_READ_QUOTE,
    ]);
  });

  it("is reported when it runs both inside and outside", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_LINK, IMPORT_QUERY],
          `  const answer = await withShareLink(${REQUEST}, (link) => readQuote(link.targetId));`,
          "  const quote = await readQuote(token);",
          "  return <p>{answer.status}{quote?.id}</p>;",
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([PAGE_THROUGH_READ_QUOTE]);
  });

  it("is named when it is a local function", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [
            IMPORT_PRISMA,
            "async function readQuote(id: string) { return prisma.quote.findFirst({ where: { id } }); }",
          ],
          "  return <p>{(await readQuote(token))?.id}</p>;",
        ),
      }),
    ).toEqual([PAGE_THROUGH_READ_QUOTE]);
  });

  it("is named, not the function between, when it is several files away", () => {
    expect(
      check({
        [PAGE]: pageWith(
          ['import { loadPage } from "@/features/quotes/load-page";'],
          "  return <p>{(await loadPage(token))?.id}</p>;",
        ),
        "src/features/quotes/load-page.ts": lines(
          'import { readQuote } from "./services/queries/read-quote";',
          "export const loadPage = async (id: string) => readQuote(id);",
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([PAGE_THROUGH_READ_QUOTE]);
  });

  it.each([
    'export { readQuote } from "./services/queries/read-quote";',
    'export * from "./services/queries/read-quote";',
  ])("is found through a re-export: %s", (barrel) => {
    expect(
      check({
        [PAGE]: pageWith(
          ['import { readQuote } from "@/features/quotes/api";'],
          "  return <p>{(await readQuote(token))?.id}</p>;",
        ),
        "src/features/quotes/api.ts": barrel,
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([PAGE_THROUGH_READ_QUOTE]);
  });

  it("is found through a dynamic import", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [],
          '  const { readQuote } = await import("@/features/quotes/services/queries/read-quote");',
          "  return <p>{(await readQuote(token))?.id}</p>;",
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([PAGE_THROUGH_READ_QUOTE]);
  });

  it("gets its own message next to another reader, and only one for two calls", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [
            IMPORT_QUERY,
            'import { readCompany } from "@/features/quotes/read-company";',
          ],
          "  await readQuote(token);",
          "  await readCompany();",
          "  await readQuote(token);",
          "  return <p>quote</p>;",
        ),
        [QUERY]: QUERY_SOURCE,
        "src/features/quotes/read-company.ts": lines(
          IMPORT_PRISMA,
          "export const readCompany = async () => prisma.organization.findFirst();",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through readCompany outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
      PAGE_THROUGH_READ_QUOTE,
    ]);
  });

  it("is named when it is a component", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [
            IMPORT_LINK,
            'import { QuoteSummary } from "@/features/quotes/components/quote-summary";',
          ],
          `  const answer = await withShareLink(${REQUEST}, async (link) => link.targetId);`,
          '  return answer.status === "open" ? <QuoteSummary id={answer.value} /> : null;',
        ),
        "src/features/quotes/components/quote-summary.tsx": lines(
          IMPORT_PRISMA,
          "export async function QuoteSummary({ id }: { id: string }) {",
          "  return <p>{(await prisma.quote.findFirst({ where: { id } }))?.title}</p>;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through QuoteSummary outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("is named when it reads the session", () => {
    expect(
      check({
        [PAGE]: pageWith(
          ['import { getOrgContext } from "@/shared/lib/auth/org-context";'],
          "  return <p>{(await getOrgContext()).organizationId}</p>;",
        ),
        "src/shared/lib/auth/org-context.ts": lines(
          IMPORT_PRISMA,
          "export async function getOrgContext() {",
          "  return { organizationId: (await prisma.member.findFirst())?.organizationId };",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through getOrgContext outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("is named when it is a server action given to a form", () => {
    expect(
      check({
        [PAGE]: pageWith(
          ['import { acceptQuote } from "@/features/quotes/accept-quote";'],
          "  return <form action={acceptQuote} />;",
        ),
        "src/features/quotes/accept-quote.ts": lines(
          '"use server";',
          IMPORT_PRISMA,
          "export async function acceptQuote() {",
          "  await prisma.quote.updateMany({ data: {} });",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through acceptQuote outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("is named when the page only re-exports it", () => {
    expect(
      check({
        [PAGE]: 'export { default } from "@/features/quotes/quote-page";',
        "src/features/quotes/quote-page.tsx": lines(
          IMPORT_PRISMA,
          "export default async function QuotePage() {",
          "  return <p>{await prisma.quote.count()}</p>;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through QuotePage outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("is named when it is the default export of its file", () => {
    expect(
      check({
        [PAGE]: pageWith(
          ['import QuoteSummary from "@/features/quotes/quote-summary";'],
          "  return <QuoteSummary />;",
        ),
        "src/features/quotes/quote-summary.tsx": lines(
          IMPORT_PRISMA,
          "export default async function QuoteSummary() {",
          "  return <p>{await prisma.quote.count()}</p>;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database through QuoteSummary outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("is not looked for in the file of the database client", () => {
    expect(
      check({
        [PAGE]: READ_OUTSIDE,
        [QUERY]: QUERY_SOURCE,
        "src/shared/lib/prisma.ts": lines(
          'import { countQueries } from "./query-counter";',
          "export const prisma = countQueries(new PrismaClient());",
        ),
        "src/shared/lib/query-counter.ts": lines(
          IMPORT_PRISMA,
          "export const countQueries = (client: unknown) => client ?? prisma;",
        ),
      }),
    ).toEqual([PAGE_THROUGH_READ_QUOTE]);
  });

  it("is not looked for in the setup of better-auth", () => {
    expect(
      check({
        [PAGE]: pageWith(
          ['import { auth } from "@/shared/lib/auth";'],
          "  return <p>{String(await auth.api.getSession())}</p>;",
        ),
        "src/shared/lib/auth/index.ts": lines(
          IMPORT_PRISMA,
          "export const auth = betterAuth({ database: prismaAdapter(prisma) });",
        ),
      }),
    ).toEqual([]);
  });
});
