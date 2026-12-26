import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  assertSignupFieldDefinitions,
  defineSignupFields,
  SignupFieldDefinitionError,
  signupFieldDefinitionProblems,
  type SignupFieldDefinition,
} from "../signup-fields";

const COMPANY: SignupFieldDefinition = {
  id: "crm.company",
  kind: "text",
  label: "crm.company-label",
  required: true,
};

const TERMS: SignupFieldDefinition = {
  id: "crm.terms",
  kind: "consent",
  label: "crm.terms-label",
  required: true,
  consent: { href: "/terms", version: 2 },
};

const SIZE: SignupFieldDefinition = {
  id: "crm.size",
  kind: "select",
  label: "crm.size-label",
  required: false,
  options: [
    { value: "s", label: "crm.size-s" },
    { value: "m", label: "crm.size-m" },
  ],
};

function problemsOf(fields: readonly SignupFieldDefinition[]): string[] {
  return signupFieldDefinitionProblems([{ module: "crm", value: fields }]);
}

describe("defineSignupFields", () => {
  it("returns the declared fields unchanged", () => {
    expect(defineSignupFields([COMPANY, TERMS])).toEqual([COMPANY, TERMS]);
  });
});

describe("signupFieldDefinitionProblems", () => {
  it("reports nothing for well-formed text, select and consent fields", () => {
    expect(problemsOf([COMPANY, SIZE, TERMS])).toEqual([]);
  });

  it("reports a field id without the module prefix", () => {
    expect(problemsOf([{ ...COMPANY, id: "company" }])).toEqual([
      'crm: signup field id must start with "crm.": company',
    ]);
  });

  it("reports a field id carrying another module's prefix", () => {
    expect(problemsOf([{ ...COMPANY, id: "legal.company" }])).toEqual([
      'crm: signup field id must start with "crm.": legal.company',
    ]);
  });

  it("reports a duplicate field id once", () => {
    expect(problemsOf([COMPANY, { ...COMPANY }])).toEqual([
      "crm: duplicate signup field id: crm.company",
    ]);
  });

  it("reports a consent field with defaultValue true", () => {
    expect(problemsOf([{ ...TERMS, defaultValue: true }])).toEqual([
      "crm.terms: a consent field cannot have a default value",
    ]);
  });

  it("reports a consent field with defaultValue false", () => {
    expect(problemsOf([{ ...TERMS, defaultValue: false }])).toEqual([
      "crm.terms: a consent field cannot have a default value",
    ]);
  });

  it("reports a protocol-relative consent href", () => {
    expect(
      problemsOf([
        { ...TERMS, consent: { href: "//evil.example/terms", version: 2 } },
      ]),
    ).toEqual([
      'crm.terms: consent.href must be an https:// URL or start with a single "/": //evil.example/terms',
    ]);
  });

  it("reports an http consent href", () => {
    expect(
      problemsOf([
        {
          ...TERMS,
          consent: { href: "http://example.com/terms", version: 2 },
        },
      ]),
    ).toEqual([
      'crm.terms: consent.href must be an https:// URL or start with a single "/": http://example.com/terms',
    ]);
  });

  it("reports a javascript: consent href", () => {
    expect(
      problemsOf([
        { ...TERMS, consent: { href: "javascript:alert(1)", version: 2 } },
      ]),
    ).toEqual([
      'crm.terms: consent.href must be an https:// URL or start with a single "/": javascript:alert(1)',
    ]);
  });

  it("accepts an https:// consent href", () => {
    expect(
      problemsOf([
        {
          ...TERMS,
          consent: { href: "https://example.com/terms", version: 2 },
        },
      ]),
    ).toEqual([]);
  });

  it("reports consent.version 0", () => {
    expect(
      problemsOf([{ ...TERMS, consent: { href: "/terms", version: 0 } }]),
    ).toEqual(["crm.terms: consent.version must be a positive integer: 0"]);
  });

  it("reports a negative consent.version", () => {
    expect(
      problemsOf([{ ...TERMS, consent: { href: "/terms", version: -1 } }]),
    ).toEqual(["crm.terms: consent.version must be a positive integer: -1"]);
  });

  it("reports a fractional consent.version", () => {
    expect(
      problemsOf([{ ...TERMS, consent: { href: "/terms", version: 1.5 } }]),
    ).toEqual(["crm.terms: consent.version must be a positive integer: 1.5"]);
  });

  it("accepts consent.version 1", () => {
    expect(
      problemsOf([{ ...TERMS, consent: { href: "/terms", version: 1 } }]),
    ).toEqual([]);
  });

  it("reports a select field without options", () => {
    const withoutOptions: SignupFieldDefinition = {
      id: "crm.size",
      kind: "select",
      label: "crm.size-label",
      required: false,
    };
    expect(problemsOf([withoutOptions])).toEqual([
      "crm.size: a select field needs at least one option",
    ]);
  });

  it("reports a select field with an empty options list", () => {
    expect(problemsOf([{ ...SIZE, options: [] }])).toEqual([
      "crm.size: a select field needs at least one option",
    ]);
  });
});

describe("assertSignupFieldDefinitions", () => {
  it("throws SignupFieldDefinitionError listing exactly the protocol-relative href problem", () => {
    let thrown: unknown = null;
    try {
      assertSignupFieldDefinitions([
        {
          module: "crm",
          value: [
            { ...TERMS, consent: { href: "//evil.example/terms", version: 2 } },
          ],
        },
      ]);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(SignupFieldDefinitionError);
    expect((thrown as SignupFieldDefinitionError).name).toBe(
      "SignupFieldDefinitionError",
    );
    expect((thrown as SignupFieldDefinitionError).problems).toEqual([
      'crm.terms: consent.href must be an https:// URL or start with a single "/": //evil.example/terms',
    ]);
    expect((thrown as SignupFieldDefinitionError).message).toBe(
      'Invalid sign-up fields:\ncrm.terms: consent.href must be an https:// URL or start with a single "/": //evil.example/terms',
    );
  });

  it("does not throw for well-formed text, select and consent fields", () => {
    expect(() =>
      assertSignupFieldDefinitions([
        { module: "crm", value: [COMPANY, SIZE, TERMS] },
      ]),
    ).not.toThrow();
  });

  it("does not throw for an empty registry", () => {
    expect(() => assertSignupFieldDefinitions([])).not.toThrow();
  });
});

describe("signupFieldDefinitionProblems: consent shape", () => {
  it("reports a consent field without consent", () => {
    expect(
      problemsOf([
        {
          id: "crm.terms",
          kind: "consent",
          label: "crm.terms-label",
          required: true,
        },
      ]),
    ).toEqual(["crm.terms: a consent field needs consent"]);
  });

  it("reports a consent field with its own schema, which would bypass the rendered version check", () => {
    expect(problemsOf([{ ...TERMS, schema: z.unknown() }])).toEqual([
      "crm.terms: a consent field cannot have a schema",
    ]);
  });

  it("still accepts a custom schema on a text field", () => {
    expect(problemsOf([{ ...COMPANY, schema: z.string() }])).toEqual([]);
  });
});
