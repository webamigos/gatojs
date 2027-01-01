// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  check,
  IMPORT_LINK,
  IMPORT_PRISMA,
  IMPORT_QUERY,
  lines,
  PAGE,
  QUERY,
  QUERY_SOURCE,
  REQUEST,
} from "./public-pages.fixture";

const SHARED_ROUTE = "src/app/api/shared/x/route.ts";
const OTHER_ROUTE = "src/app/api/quotes/route.ts";
const APP_PAGE = "src/app/[locale]/(app)/quotes/page.tsx";

const PAGE_DIRECT =
  "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#default uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.";
const ACCEPT_DIRECT =
  "src/features/quotes/services/commands/accept-quote.ts#acceptQuote uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.";

const WRITE = "  await prisma.quote.updateMany({ data: { accepted: true } });";
const SAFE_CALL = `  await withShareLink(${REQUEST}, (link) => prisma.quote.update({ where: { id: link.targetId }, data: {} }));`;

const actionWith = (imports: readonly string[], ...body: string[]) =>
  lines(
    '"use server";',
    ...imports,
    "export async function acceptQuote(token: string) {",
    ...body,
    "}",
  );

describe("the import of withShareLink", () => {
  const ACCEPTED = [
    ["the barrel", IMPORT_LINK, "withShareLink"],
    [
      "its own file",
      'import { withShareLink } from "@/features/share-links/services/with-share-link";',
      "withShareLink",
    ],
    [
      "another name",
      'import { withShareLink as openLink } from "@/features/share-links/server";',
      "openLink",
    ],
    [
      "a namespace",
      'import * as shareLinks from "@/features/share-links/server";',
      "shareLinks.withShareLink",
    ],
  ] as const;

  it.each(ACCEPTED)(
    "through %s protects the work in the given function",
    (_name, imported, callee) => {
      expect(
        check({
          [PAGE]: lines(
            imported,
            IMPORT_PRISMA,
            "export default async function Page({ token }: { token: string }) {",
            `  const answer = await ${callee}(${REQUEST}, () => prisma.quote.findFirst());`,
            "  return <p>{answer.status}</p>;",
            "}",
          ),
        }),
      ).toEqual([]);
    },
  );

  it.each(ACCEPTED)(
    "through %s makes a server action a public entry",
    (_name, imported, callee) => {
      expect(
        check({
          [ACTIONS]: actionWith(
            [imported, IMPORT_PRISMA],
            `  await ${callee}(${REQUEST}, async (link) => link.targetId);`,
            WRITE,
          ),
        }),
      ).toEqual([ACCEPT_DIRECT]);
    },
  );

  it.each([
    [
      "another feature",
      'import { withShareLink } from "@/features/billing/with-share-link";',
    ],
    [
      "a feature with a similar name",
      'import { withShareLink } from "@/features/share-links-extra/server";',
    ],
    [
      "the page itself",
      "const withShareLink = async (_request: unknown, fn: () => unknown) => fn();",
    ],
  ])("from %s protects nothing", (_name, declared) => {
    expect(
      check({
        [PAGE]: lines(
          declared,
          IMPORT_PRISMA,
          "export default async function Page({ token }: { token: string }) {",
          `  await withShareLink(${REQUEST}, () => prisma.quote.findFirst());`,
          "  return <p>quote</p>;",
          "}",
        ),
      }),
    ).toEqual([PAGE_DIRECT]);
  });

  it("is the only function of the module that protects the work given to it", () => {
    expect(
      check({
        [PAGE]: lines(
          'import { countOpenings } from "@/features/share-links/server";',
          IMPORT_PRISMA,
          "export default async function Page({ token }: { token: string }) {",
          "  await countOpenings(token, () => prisma.quote.findFirst());",
          "  return <p>quote</p>;",
          "}",
        ),
      }),
    ).toEqual([PAGE_DIRECT]);
  });

  it("protects a function that a helper takes as a parameter", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_LINK,
          IMPORT_PRISMA,
          "const openQuote = (token: string, work: () => Promise<number>) =>",
          `  withShareLink(${REQUEST}, work);`,
          "export default async function Page({ token }: { token: string }) {",
          "  const answer = await openQuote(token, async () => 1);",
          "  return <p>{answer.status}</p>;",
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("does not report the queries of the module that checks the link", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_LINK,
          "export default async function Page({ token }: { token: string }) {",
          `  const answer = await withShareLink(${REQUEST}, async (link) => link.targetId);`,
          "  return <p>{answer.status}</p>;",
          "}",
        ),
        "src/features/share-links/server.ts":
          'export { withShareLink } from "./services/with-share-link";',
        "src/features/share-links/services/with-share-link.ts": lines(
          IMPORT_PRISMA,
          "export async function withShareLink(request: unknown, fn: (link: unknown) => unknown) {",
          "  return fn(await prisma.shareLink.findFirst());",
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("a server action that opens a link", () => {
  it("and works only inside the given function passes", () => {
    expect(
      check({
        [ACTIONS]: actionWith([IMPORT_LINK, IMPORT_PRISMA], SAFE_CALL),
      }),
    ).toEqual([]);
  });

  it.each([
    ["before", [WRITE, SAFE_CALL]],
    ["after", [SAFE_CALL, WRITE]],
  ])("and works %s the call is reported", (_name, body) => {
    expect(
      check({
        [ACTIONS]: actionWith([IMPORT_LINK, IMPORT_PRISMA], ...body),
      }),
    ).toEqual([ACCEPT_DIRECT]);
  });

  it("through an imported helper, and works after it, is reported", () => {
    expect(
      check({
        [ACTIONS]: actionWith(
          [
            'import { openQuote } from "@/features/quotes/open-quote";',
            IMPORT_PRISMA,
          ],
          "  await openQuote(token);",
          WRITE,
        ),
        "src/features/quotes/open-quote.ts": lines(
          IMPORT_LINK,
          IMPORT_QUERY,
          `export const openQuote = (token: string) => withShareLink(${REQUEST}, (link) => readQuote(link.targetId));`,
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([ACCEPT_DIRECT]);
  });

  it("through a helper that reads after the call is reported with the helper", () => {
    expect(
      check({
        [ACTIONS]: actionWith(
          ['import { openQuote } from "@/features/quotes/open-quote";'],
          "  await openQuote(token);",
        ),
        "src/features/quotes/open-quote.ts": lines(
          IMPORT_LINK,
          IMPORT_PRISMA,
          "export async function openQuote(token: string) {",
          SAFE_CALL,
          "  return prisma.quote.count();",
          "}",
        ),
      }),
    ).toEqual([
      "src/features/quotes/services/commands/accept-quote.ts#acceptQuote uses the database through openQuote outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("does not make the other actions of its file public", () => {
    expect(
      check({
        [ACTIONS]: lines(
          actionWith([IMPORT_LINK, IMPORT_PRISMA], SAFE_CALL),
          "export async function renameQuote() {",
          WRITE,
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

it("a server action that never opens a link is left to other tests", () => {
  expect(check({ [ACTIONS]: actionWith([IMPORT_PRISMA], WRITE) })).toEqual([]);
});

describe("an inline action", () => {
  it("of a public page is reported by its name, without the page", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_PRISMA,
          "export default function Page() {",
          "  async function accept() {",
          '    "use server";',
          "    await prisma.quote.updateMany({ data: {} });",
          "  }",
          "  return <form action={accept} />;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#accept uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("without a name is reported by its line", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_PRISMA,
          "export default function Page() {",
          "  return (",
          "    <form",
          "      action={async () => {",
          '        "use server";',
          "        await prisma.quote.updateMany({ data: {} });",
          "      }}",
          "    />",
          "  );",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.tsx#5 uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  const appPageWith = (...body: string[]) =>
    lines(
      IMPORT_LINK,
      IMPORT_PRISMA,
      "export default async function Page({ token }: { token: string }) {",
      "  async function accept() {",
      '    "use server";',
      ...body,
      "  }",
      "  return <form action={accept}>{await prisma.quote.count()}</form>;",
      "}",
    );

  it("of another page is reported when it opens a link and works after it", () => {
    expect(check({ [APP_PAGE]: appPageWith(SAFE_CALL, WRITE) })).toEqual([
      "src/app/[locale]/(app)/quotes/page.tsx#accept uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("of another page passes when it opens no link", () => {
    expect(check({ [APP_PAGE]: appPageWith(WRITE) })).toEqual([]);
  });
});

describe("a route handler", () => {
  it("under api/shared that reads without a link is reported", () => {
    expect(
      check({
        [SHARED_ROUTE]: lines(
          IMPORT_PRISMA,
          "export async function GET() {",
          "  return Response.json(await prisma.quote.count());",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/api/shared/x/route.ts#GET uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });

  it("under api/shared that reads inside the given function passes", () => {
    expect(
      check({
        [SHARED_ROUTE]: lines(
          IMPORT_LINK,
          IMPORT_PRISMA,
          "export async function GET() {",
          '  const token = "x";',
          `  return Response.json(await withShareLink(${REQUEST}, () => prisma.quote.count()));`,
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("in another place is reported only for the method that opens a link", () => {
    expect(
      check({
        [OTHER_ROUTE]: lines(
          IMPORT_LINK,
          IMPORT_PRISMA,
          "export async function GET() {",
          "  return Response.json(await prisma.quote.count());",
          "}",
          "export async function POST() {",
          '  const token = "x";',
          SAFE_CALL,
          "  return Response.json(await prisma.quote.count());",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/api/quotes/route.ts#POST uses the database outside of the function given to withShareLink. Move this work into that function: nothing else runs in the organization of a checked link.",
    ]);
  });
});

describe("a file that is not checked", () => {
  const READING_PAGE = lines(
    IMPORT_PRISMA,
    "export default async function Page() {",
    "  return <p>{await prisma.quote.count()}</p>;",
    "}",
  );

  it.each([
    ["a page outside of the public ones", APP_PAGE],
    [
      "a test next to a public page",
      "src/app/[locale]/(shared)/shared/quotes/[token]/page.test.tsx",
    ],
    [
      "a file in __tests__ of a public page",
      "src/app/[locale]/(shared)/shared/quotes/[token]/__tests__/helper.tsx",
    ],
  ])("%s passes", (_name, file) => {
    expect(check({ [file]: READING_PAGE })).toEqual([]);
  });

  it("a page outside of the public ones passes when its inline action is safe", () => {
    expect(
      check({
        [APP_PAGE]: lines(
          IMPORT_LINK,
          IMPORT_PRISMA,
          "export default async function Page({ token }: { token: string }) {",
          "  async function accept() {",
          '    "use server";',
          SAFE_CALL,
          "  }",
          SAFE_CALL,
          "  return <form action={accept}>{await prisma.quote.count()}</form>;",
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it.each([
    "src/features/quotes/route.ts",
    "examples/src/app/api/shared/x/summary.ts",
  ])("%s passes, because it is not a part of the app", (file) => {
    expect(
      check({
        [file]: lines(
          IMPORT_LINK,
          IMPORT_PRISMA,
          "export async function GET(token: string) {",
          SAFE_CALL,
          "  return Response.json(await prisma.quote.count());",
          "}",
        ),
      }),
    ).toEqual([]);
  });

  it("generated code passes, also when a public page imports it", () => {
    expect(
      check({
        [PAGE]: lines(
          'import { readQuote } from "@/generated/read-quote";',
          "export default async function Page() {",
          '  return <p>{(await readQuote("x"))?.id}</p>;',
          "}",
        ),
        "src/generated/read-quote.ts": QUERY_SOURCE,
      }),
    ).toEqual([]);
  });
});
