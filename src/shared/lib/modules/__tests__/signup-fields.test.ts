import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  assertSignupFieldDefinitions,
  defineSignupFields,
  SignupFieldDefinitionError,
  signupFieldDefinitionProblems,
  signupFieldSchema,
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

function accepts(field: SignupFieldDefinition, value: unknown): boolean {
  return signupFieldSchema(field).safeParse(value).success;
}

const CONTROL_CHARACTER = fc
  .oneof(
    fc.integer({ min: 0x00, max: 0x1f }),
    fc.integer({ min: 0x7f, max: 0x9f }),
  )
  .map((code) => String.fromCharCode(code));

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

describe("signupFieldSchema defaults", () => {
  const text = COMPANY;
  const tel: SignupFieldDefinition = {
    id: "crm.phone",
    kind: "tel",
    label: "crm.phone-label",
    required: true,
  };
  const checkbox: SignupFieldDefinition = {
    id: "crm.newsletter",
    kind: "checkbox",
    label: "crm.newsletter-label",
    required: false,
  };

  it("text refuses an empty string", () => {
    expect(accepts(text, "")).toBe(false);
  });

  it("text accepts 200 characters", () => {
    expect(accepts(text, "x".repeat(200))).toBe(true);
  });

  it("text refuses 201 characters", () => {
    expect(accepts(text, "x".repeat(201))).toBe(false);
  });

  it("text refuses a NUL character", () => {
    expect(accepts(text, "a\u0000b")).toBe(false);
  });

  it("text refuses a number", () => {
    expect(accepts(text, 42)).toBe(false);
  });

  it("tel accepts digits, spaces, plus, dashes and parentheses", () => {
    expect(accepts(tel, "+48 (12) 345-67")).toBe(true);
  });

  it("tel accepts 3 characters and refuses 2", () => {
    expect(accepts(tel, "123")).toBe(true);
    expect(accepts(tel, "12")).toBe(false);
  });

  it("tel accepts 32 characters and refuses 33", () => {
    expect(accepts(tel, "1".repeat(32))).toBe(true);
    expect(accepts(tel, "1".repeat(33))).toBe(false);
  });

  it("tel refuses a letter", () => {
    expect(accepts(tel, "12a45")).toBe(false);
  });

  it("select accepts a declared option and refuses another value", () => {
    expect(accepts(SIZE, "m")).toBe(true);
    expect(accepts(SIZE, "xl")).toBe(false);
  });

  it("checkbox accepts booleans and refuses the string true", () => {
    expect(accepts(checkbox, true)).toBe(true);
    expect(accepts(checkbox, false)).toBe(true);
    expect(accepts(checkbox, "true")).toBe(false);
  });

  it("a required consent with version 2 accepts the number 2", () => {
    expect(accepts(TERMS, 2)).toBe(true);
  });

  it("a required consent with version 2 refuses false, true, the string 2 and the number 1", () => {
    expect(accepts(TERMS, false)).toBe(false);
    expect(accepts(TERMS, true)).toBe(false);
    expect(accepts(TERMS, "2")).toBe(false);
    expect(accepts(TERMS, 1)).toBe(false);
  });

  it("a field's own schema replaces the default", () => {
    const code: SignupFieldDefinition = {
      ...COMPANY,
      id: "crm.code",
      schema: z.string().regex(/^[A-Z]{3}$/),
    };

    expect(accepts(code, "ABC")).toBe(true);
    expect(accepts(code, "abc")).toBe(false);
  });
});

describe("signupFieldSchema text default (property)", () => {
  test.prop([
    fc.string({ maxLength: 50 }),
    CONTROL_CHARACTER,
    fc.string({ maxLength: 50 }),
  ])(
    "refuses any string containing a control character",
    (before, control, after) => {
      expect(accepts(COMPANY, `${before}${control}${after}`)).toBe(false);
    },
  );

  test.prop([fc.stringMatching(/^[A-Za-z0-9]{1,200}$/)])(
    "accepts any 1 to 200 letters and digits",
    (value) => {
      expect(accepts(COMPANY, value)).toBe(true);
    },
  );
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

describe("signupFieldSchema: required checkbox and email length", () => {
  const requiredCheckbox: SignupFieldDefinition = {
    id: "crm.adult",
    kind: "checkbox",
    label: "crm.adult-label",
    required: true,
  };
  const email: SignupFieldDefinition = {
    id: "crm.billing-email",
    kind: "email",
    label: "crm.billing-email-label",
    required: true,
  };
  const EMAIL_254 = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.com`;
  const EMAIL_255 = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(58)}.com`;

  it("a required checkbox refuses false", () => {
    expect(accepts(requiredCheckbox, false)).toBe(false);
  });

  it("a required checkbox accepts true", () => {
    expect(accepts(requiredCheckbox, true)).toBe(true);
  });

  it("the default email schema accepts a 254-character address", () => {
    expect(EMAIL_254).toHaveLength(254);
    expect(accepts(email, EMAIL_254)).toBe(true);
  });

  it("the default email schema refuses a 255-character address", () => {
    expect(EMAIL_255).toHaveLength(255);
    expect(accepts(email, EMAIL_255)).toBe(false);
  });
});
