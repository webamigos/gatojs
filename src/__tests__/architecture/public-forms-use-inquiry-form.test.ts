// @vitest-environment node
import { describe, expect, it } from "vitest";
import { check, IMPORT_PRISMA, lines, pageWith } from "./public-pages.fixture";

const PAGE = "src/app/[locale]/(forms)/forms/[address]/page.tsx";
const LAYOUT = "src/app/[locale]/(forms)/layout.tsx";
const APP_PAGE = "src/app/[locale]/(app)/inquiries/page.tsx";
const ACTION = "src/features/inquiries/services/commands/submit-inquiry.ts";
const ROUTE = "src/app/api/inquiries/route.ts";
const QUERY = "src/features/inquiries/services/read-form.ts";

const IMPORT_FORM =
  'import { withInquiryForm } from "@/features/inquiries/services/with-inquiry-form";';
const IMPORT_QUERY =
  'import { readForm } from "@/features/inquiries/services/read-form";';
const QUERY_SOURCE = lines(
  IMPORT_PRISMA,
  "export async function readForm(id: string) {",
  "  return prisma.inquiryForm.findFirst({ where: { id } });",
  "}",
);

const SAFE_CALL =
  "  const answer = await withInquiryForm(token, (form) => prisma.inquiry.count({ where: { formId: form.id } }));";
const READ = "  const count = await prisma.inquiry.count();";
const RENDER = "  return <p>form</p>;";

const PAGE_DIRECT =
  "src/app/[locale]/(forms)/forms/[address]/page.tsx#default uses the database outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.";
const PAGE_THROUGH_READ_FORM =
  "src/app/[locale]/(forms)/forms/[address]/page.tsx#default uses the database through readForm outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.";
const PAGE_RETURNS_JSX =
  "src/app/[locale]/(forms)/forms/[address]/page.tsx#default returns a part of the page from the function given to withInquiryForm. Return data and render it after the call: components run later, outside of the organization of the form.";
const SUBMIT_DIRECT =
  "src/features/inquiries/services/commands/submit-inquiry.ts#submitInquiry uses the database outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.";

const actionWith = (imports: readonly string[], ...body: string[]) =>
  lines(
    '"use server";',
    ...imports,
    "export async function submitInquiry(token: string) {",
    ...body,
    "}",
  );

describe("a page of a public form", () => {
  it("without data passes", () => {
    expect(check({ [PAGE]: pageWith([], RENDER) })).toEqual([]);
  });

  it("that reads inside the given function and renders after the call passes", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_FORM, IMPORT_PRISMA],
          SAFE_CALL,
          '  return answer.status === "open" ? <p>{answer.value}</p> : <p>closed</p>;',
        ),
      }),
    ).toEqual([]);
  });

  it("that reads through an imported query inside the given function passes", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_FORM, IMPORT_QUERY],
          "  const answer = await withInquiryForm(token, (form) => readForm(form.id));",
          "  return <p>{answer.status}</p>;",
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([]);
  });

  it.each([
    ["before the call", [READ, SAFE_CALL]],
    ["after the call", [SAFE_CALL, READ]],
    ["without any call", [READ]],
    [
      "in the first argument",
      [
        '  const answer = await withInquiryForm((await prisma.inquiryForm.findFirst())?.key ?? "", async (form) => form.id);',
      ],
    ],
  ])("that reads %s is reported", (_name, body) => {
    expect(
      check({
        [PAGE]: pageWith([IMPORT_FORM, IMPORT_PRISMA], ...body, RENDER),
      }),
    ).toEqual([PAGE_DIRECT]);
  });

  it("that reads through an imported query outside is reported with the query", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_QUERY],
          "  const form = await readForm(token);",
          "  return <p>{form?.title}</p>;",
        ),
        [QUERY]: QUERY_SOURCE,
      }),
    ).toEqual([PAGE_THROUGH_READ_FORM]);
  });

  it("that reads in generateMetadata is reported by that name", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_PRISMA,
          "export async function generateMetadata() {",
          "  return { title: (await prisma.inquiryForm.findFirst())?.title };",
          "}",
          "export default function Page() { return <p>form</p>; }",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(forms)/forms/[address]/page.tsx#generateMetadata uses the database outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.",
    ]);
  });

  it("is checked together with the layout of the public forms", () => {
    expect(
      check({
        [LAYOUT]: lines(
          IMPORT_PRISMA,
          "export default async function Layout() {",
          "  return <p>{await prisma.organization.count()}</p>;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(forms)/layout.tsx#default uses the database outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.",
    ]);
  });

  it("with an inline action that writes without the form is reported by its name", () => {
    expect(
      check({
        [PAGE]: lines(
          IMPORT_PRISMA,
          "export default function Page() {",
          "  async function send() {",
          '    "use server";',
          "    await prisma.inquiry.deleteMany();",
          "  }",
          "  return <form action={send} />;",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/[locale]/(forms)/forms/[address]/page.tsx#send uses the database outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.",
    ]);
  });
});

it("a file with the folder of public forms in the middle of its path is not such a page", () => {
  expect(
    check({
      "src/examples/src/app/[locale]/(forms)/forms/page.tsx": pageWith(
        [IMPORT_PRISMA],
        READ,
        RENDER,
      ),
    }),
  ).toEqual([]);
});

describe("the function given to withInquiryForm", () => {
  it.each([
    ["an element", "<section><p>{form.title}</p></section>"],
    ["a self-closing element", "<Form title={form.title} />"],
    ["a fragment", "<>{form.title}</>"],
    ["an element inside data", "{ id: form.id, body: <p>form</p> }"],
  ])("that returns %s is reported once", (_name, returned) => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_FORM],
          `  const answer = await withInquiryForm(token, async (form) => { return ${returned}; });`,
          '  return answer.status === "open" ? <div>{answer.value}</div> : null;',
        ),
      }),
    ).toEqual([PAGE_RETURNS_JSX]);
  });
});

describe("the import of withInquiryForm", () => {
  it.each([
    [
      "another name",
      'import { withInquiryForm as openForm } from "@/features/inquiries/services/with-inquiry-form";',
      "openForm",
    ],
    [
      "a namespace",
      'import * as forms from "@/features/inquiries/services/with-inquiry-form";',
      "forms.withInquiryForm",
    ],
    [
      "another file of the module",
      'import { withInquiryForm } from "@/features/inquiries/server";',
      "withInquiryForm",
    ],
  ])(
    "through %s protects only the given function",
    (_name, imported, callee) => {
      const call = `  await ${callee}(token, () => prisma.inquiry.count());`;

      expect(
        check({ [PAGE]: pageWith([imported, IMPORT_PRISMA], call, RENDER) }),
      ).toEqual([]);
      expect(
        check({ [ACTION]: actionWith([imported, IMPORT_PRISMA], call, READ) }),
      ).toEqual([SUBMIT_DIRECT]);
    },
  );

  it.each([
    [
      "another feature",
      'import { withInquiryForm } from "@/features/billing/with-inquiry-form";',
    ],
    [
      "a feature with a similar name",
      'import { withInquiryForm } from "@/features/inquiries-extra/server";',
    ],
    [
      "the page itself",
      "const withInquiryForm = async (_address: unknown, fn: () => unknown) => fn();",
    ],
  ])("from %s protects nothing", (_name, declared) => {
    expect(
      check({
        [PAGE]: pageWith(
          [declared, IMPORT_PRISMA],
          "  await withInquiryForm(token, () => prisma.inquiry.count());",
          RENDER,
        ),
      }),
    ).toEqual([PAGE_DIRECT]);
  });

  it("is the only function of the module that protects the work given to it", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [
            'import { withForm } from "@/features/inquiries/services/with-inquiry-form";',
            IMPORT_PRISMA,
          ],
          "  await withForm(token, () => prisma.inquiry.count());",
          RENDER,
        ),
      }),
    ).toEqual([PAGE_DIRECT]);
  });

  it("does not report the search of the form in the wrapper itself", () => {
    expect(
      check({
        [PAGE]: pageWith(
          [IMPORT_FORM],
          "  const answer = await withInquiryForm(token, async (form) => form.id);",
          "  return <p>{answer.status}</p>;",
        ),
        "src/features/inquiries/services/with-inquiry-form.ts": lines(
          IMPORT_PRISMA,
          "export async function withInquiryForm(address: unknown, fn: (form: unknown) => unknown) {",
          "  return fn(await prisma.inquiryForm.findFirst());",
          "}",
        ),
      }),
    ).toEqual([]);
  });
});

describe("another entry that opens a form", () => {
  const RELATIVE_IMPORT =
    'import { withInquiryForm } from "../with-inquiry-form";';

  it("passes as a server action that works only inside the given function", () => {
    expect(
      check({
        [ACTION]: actionWith([RELATIVE_IMPORT, IMPORT_PRISMA], SAFE_CALL),
      }),
    ).toEqual([]);
  });

  it.each([
    ["before", [READ, SAFE_CALL]],
    ["after", [SAFE_CALL, READ]],
  ])("is reported as a server action that works %s the call", (_name, body) => {
    expect(
      check({
        [ACTION]: actionWith([RELATIVE_IMPORT, IMPORT_PRISMA], ...body),
      }),
    ).toEqual([SUBMIT_DIRECT]);
  });

  it("is reported as a route only for the method that opens a form", () => {
    expect(
      check({
        [ROUTE]: lines(
          IMPORT_FORM,
          IMPORT_PRISMA,
          "export async function GET() {",
          "  return Response.json(await prisma.inquiry.count());",
          "}",
          "export async function POST() {",
          '  const token = "x";',
          SAFE_CALL,
          "  return Response.json(await prisma.inquiry.count());",
          "}",
        ),
      }),
    ).toEqual([
      "src/app/api/inquiries/route.ts#POST uses the database outside of the function given to withInquiryForm. Move this work into that function: nothing else runs in the organization of an open form.",
    ]);
  });

  it("is left to other tests when it never opens a form", () => {
    expect(
      check({
        [ACTION]: actionWith([IMPORT_PRISMA], READ),
        [APP_PAGE]: pageWith([IMPORT_PRISMA], READ, RENDER),
      }),
    ).toEqual([]);
  });
});
