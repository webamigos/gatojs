// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findUnprotectedPublicWork } from "../../../scripts/lib/architecture/public-pages";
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
import { readSourceMap } from "./source-map.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const PAGE_DIRECT =
  "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.";
const PAGE_RETURNS_JSX =
  "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default returns a part of the page from the function given to withShareLink. Return data and render it after the call: components run later, outside of the organization of the link.";

const SAFE_CALL = `  const answer = await withShareLink(${REQUEST}, (link) => prisma.quote.findFirst({ where: { id: link.targetId } }));`;
const READ = "  const count = await prisma.quote.count();";

it("the repository has no public work outside of a checked link", () => {
  expect(findUnprotectedPublicWork(readSourceMap(repoRoot, ["src"]))).toEqual(
    [],
  );
});

describe("a page behind a link", () => {
  it("without data passes", () => {
    expect(check({ [PAGE]: pageWith([], "  return <p>{token}</p>;") })).toEqual(
      [],
    );
  });

  it("that reads inside the given function and renders after the call passes", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_LINK, IMPORT_PRISMA],
          SAFE_CALL,
          '  return answer.status === "open" ? <p>{answer.value?.id}</p> : <p>closed</p>;',
        ),
      }),
    ).toEqual([]);
  });

  it("that reads through an imported query inside the given function passes", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_LINK, IMPORT_QUERY],
          `  const answer = await withShareLink(${REQUEST}, (link) => readQuote(link.targetId));`,
          "  return <p>{answer.status}</p>;",
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([]);
  });

  it.each([
    [
      "a function declaration",
      "async function loadQuote(link: { targetId: string }) { return prisma.quote.findFirst({ where: { id: link.targetId } }); }",
    ],
    [
      "an arrow function",
      "const loadQuote = (link: { targetId: string }) => prisma.quote.findFirst({ where: { id: link.targetId } });",
    ],
  ])("that gives a named local function, %s, passes", (_name, loader) => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_LINK, IMPORT_PRISMA, loader],
          `  const answer = await withShareLink(${REQUEST}, loadQuote);`,
          "  return <p>{answer.status}</p>;",
        ),
      }),
    ).toEqual([]);
  });

  it("that uses a local helper only inside the given function passes", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [
            IMPORT_LINK,
            IMPORT_PRISMA,
            "const findQuote = (id: string) => prisma.quote.findFirst({ where: { id } });",
          ],
          `  const answer = await withShareLink(${REQUEST}, async (link) => findQuote(link.targetId));`,
          "  return <p>{answer.status}</p>;",
        ),
      }),
    ).toEqual([]);
  });

  it.each([
    ["before the call", [READ, SAFE_CALL]],
    ["after the call", [SAFE_CALL, READ]],
    [
      "after an ignored closed",
      [SAFE_CALL, '  if (answer.status === "closed") {}', READ],
    ],
    ["without any call", [READ]],
    [
      "in the first argument",
      [
        '  const answer = await withShareLink({ token: (await prisma.quote.findFirst())?.token ?? "", target: "quotes.version" }, async (link) => link.targetId);',
      ],
    ],
    ["before and after the call, once", [READ, SAFE_CALL, READ]],
  ])("that reads %s is reported", (_name, body) => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_LINK, IMPORT_PRISMA],
          ...body,
          "  return <p>quote</p>;",
        ),
      }),
    ).toEqual([PAGE_DIRECT]);
  });

  it("that reads in generateMetadata is reported by that name", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_PRISMA,
          "export async function generateMetadata() {",
          "  return { title: (await prisma.quote.findFirst())?.title };",
          "}",
          "export default function Page() { return <p>quote</p>; }",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#generateMetadata uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("is checked together with the layout of the public pages", () => {
    expect(
      check({
        "src/app/[locale]/(shared)/layout.tsx": lines(
          IMPORT_PRISMA,
          "export default async function Layout() {",
          "  return <p>{await prisma.organization.count()}</p>;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/layout.tsx#default uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });
});

describe("the database on a public page", () => {
  it.each([
    [
      "a renamed import",
      'import { prisma as db } from "@/shared/lib/prisma";',
      "  return <p>{await db.quote.count()}</p>;",
    ],
    [
      "a namespace",
      'import * as database from "@/shared/lib/prisma";',
      "  return <p>{await database.prisma.quote.count()}</p>;",
    ],
    [
      "a dynamic import",
      "",
      '  const { prisma } = await import("@/shared/lib/prisma"); return <p>{await prisma.quote.count()}</p>;',
    ],
  ])("taken through %s is reported", (_name, imported, body) => {
    expect(check({ [PAGE]: pageWith([imported], body) })).toEqual([
      PAGE_DIRECT,
    ]);
  });

  it.each([
    'import type { prisma } from "@/shared/lib/prisma";',
    'import { type prisma } from "@/shared/lib/prisma";',
  ])("imported only as a type passes: %s", (imported) => {
    expect(
      check({
        [PAGE]: pageWith(
          [imported, "type Database = typeof prisma;"],
          "  const database: Database | null = null;",
          "  return <p>{String(database)}</p>;",
        ),
      }),
    ).toEqual([]);
  });
});

describe("the function given to withShareLink", () => {
  it.each([
    ["an element", "<section><p>{link.targetId}</p></section>"],
    ["a self-closing element", "<Quote id={link.targetId} />"],
    ["a fragment", "<>{link.targetId}</>"],
    ["an element inside data", "{ id: link.targetId, body: <p>quote</p> }"],
  ])("that returns %s is reported once", (_name, returned) => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_LINK],
          `  const answer = await withShareLink(${REQUEST}, async (link) => { return ${returned}; });`,
          '  return answer.status === "open" ? <div>{answer.value}</div> : null;',
        ),
      }),
    ).toEqual([PAGE_RETURNS_JSX]);
  });

  it("is checked for a part of the page when it is a named local function", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [
            IMPORT_LINK,
            "const renderQuote = async (link: { targetId: string }) => <p>{link.targetId}</p>;",
          ],
          `  const answer = await withShareLink(${REQUEST}, renderQuote);`,
          '  return answer.status === "open" ? <div>{answer.value}</div> : null;',
        ),
      }),
    ).toEqual([PAGE_RETURNS_JSX]);
  });
});
