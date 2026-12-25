import { APIError } from "better-auth/api";
import { describe, expect, it } from "vitest";
import { signupFields as fixtureFields } from "@/test/fixtures/signup-module/signup";
import type { SignupFieldDefinition } from "@/shared/lib/modules/signup-fields";
import {
  hasRequiredSignupField,
  validatedSignupFields,
  validateSignupFields,
} from "../signup-field-validation";

const EXTRA_FIELDS: readonly SignupFieldDefinition[] = [
  {
    id: "extra.size",
    kind: "select",
    label: "extra.size-label",
    required: false,
    options: [
      { value: "s", label: "extra.size-s" },
      { value: "m", label: "extra.size-m" },
    ],
  },
];

const FIXTURE = [{ module: "fixture", value: fixtureFields }];
const BOTH = [...FIXTURE, { module: "extra", value: EXTRA_FIELDS }];

const VALID = { "fixture.company": "Acme", "fixture.terms": 2 };

describe("validateSignupFields with the fixture module", () => {
  it("accepts the required fields and groups them under the fixture module", () => {
    const result = validateSignupFields({
      definitions: FIXTURE,
      values: VALID,
    });

    expect(result).toEqual({
      ok: true,
      valuesByModule: new Map([
        ["fixture", { "fixture.company": "Acme", "fixture.terms": 2 }],
      ]),
    });
  });

  it("keeps an optional checkbox value with its module", () => {
    const result = validateSignupFields({
      definitions: FIXTURE,
      values: { ...VALID, "fixture.newsletter": true },
    });

    expect(result).toEqual({
      ok: true,
      valuesByModule: new Map([
        [
          "fixture",
          {
            "fixture.company": "Acme",
            "fixture.terms": 2,
            "fixture.newsletter": true,
          },
        ],
      ]),
    });
  });

  it("refuses a missing required text field", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { "fixture.terms": 2 },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.company" });
  });

  it("refuses a missing required consent without calling it outdated", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { "fixture.company": "Acme" },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms" });
  });

  it("refuses an unknown field id of the same module", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.role": "admin" },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.role" });
  });

  it("refuses an id of a module that declares no fields", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "crm.company": "Acme" },
      }),
    ).toEqual({ ok: false, fieldId: "crm.company" });
  });

  it("refuses a __proto__ key parsed from JSON as an unknown id", () => {
    const values: unknown = JSON.parse(
      '{"fixture.company":"Acme","fixture.terms":2,"__proto__":{"polluted":true}}',
    );

    expect(validateSignupFields({ definitions: FIXTURE, values })).toEqual({
      ok: false,
      fieldId: "__proto__",
    });
  });

  it("refuses a constructor key as an unknown id", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, constructor: "x" },
      }),
    ).toEqual({ ok: false, fieldId: "constructor" });
  });

  it("refuses a values payload that is not an object with an empty field id", () => {
    expect(validateSignupFields({ definitions: FIXTURE, values: "x" })).toEqual(
      { ok: false, fieldId: "" },
    );
    expect(
      validateSignupFields({ definitions: FIXTURE, values: null }),
    ).toEqual({ ok: false, fieldId: "" });
    expect(validateSignupFields({ definitions: FIXTURE, values: 42 })).toEqual({
      ok: false,
      fieldId: "",
    });
  });

  it("refuses a number in a text field", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.company": 42 },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.company" });
  });

  it("refuses a 201-character text value", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.company": "x".repeat(201) },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.company" });
  });

  it("refuses the string true in a checkbox", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.newsletter": "true" },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.newsletter" });
  });

  it("marks consent version 1 as outdated when the current version is 2", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.terms": 1 },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms", consentOutdated: true });
  });

  it("marks consent version 3 as outdated when the current version is 2", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.terms": 3 },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms", consentOutdated: true });
  });

  it("refuses a consent sent as the boolean true without calling it outdated", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.terms": true },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms" });
  });

  it("refuses a consent sent as the string 2 without calling it outdated", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.terms": "2" },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms" });
  });

  it("refuses consent version 0 without calling it outdated", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.terms": 0 },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms" });
  });

  it("refuses a fractional consent version without calling it outdated", () => {
    expect(
      validateSignupFields({
        definitions: FIXTURE,
        values: { ...VALID, "fixture.terms": 1.5 },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.terms" });
  });
});

describe("validateSignupFields across modules", () => {
  it("gives each module only its own values", () => {
    const result = validateSignupFields({
      definitions: BOTH,
      values: { ...VALID, "extra.size": "m" },
    });

    expect(result).toEqual({
      ok: true,
      valuesByModule: new Map<string, Record<string, unknown>>([
        ["fixture", { "fixture.company": "Acme", "fixture.terms": 2 }],
        ["extra", { "extra.size": "m" }],
      ]),
    });
  });

  it("refuses a value outside the other module's select options", () => {
    expect(
      validateSignupFields({
        definitions: BOTH,
        values: { ...VALID, "extra.size": "xl" },
      }),
    ).toEqual({ ok: false, fieldId: "extra.size" });
  });

  it("refuses the fixture ids once the fixture module is no longer declared", () => {
    expect(
      validateSignupFields({
        definitions: [{ module: "extra", value: EXTRA_FIELDS }],
        values: { "fixture.company": "Acme" },
      }),
    ).toEqual({ ok: false, fieldId: "fixture.company" });
  });

  it("accepts an empty object when no module declares fields", () => {
    expect(validateSignupFields({ definitions: [], values: {} })).toEqual({
      ok: true,
      valuesByModule: new Map(),
    });
  });
});

const UNAVAILABLE_CONSENT: SignupFieldDefinition = {
  id: "closed.terms",
  kind: "consent",
  label: "closed.terms-label",
  required: true,
  consent: { href: "/terms", version: 1 },
  unavailable: true,
};

const UNAVAILABLE_OPTIONAL: SignupFieldDefinition = {
  id: "closed.note",
  kind: "text",
  label: "closed.note-label",
  required: false,
  unavailable: true,
};

function refusalOf(
  definitions: Parameters<typeof validatedSignupFields>[0]["definitions"],
  values: unknown,
): unknown {
  try {
    return { returned: validatedSignupFields({ definitions, values }) };
  } catch (error) {
    return error;
  }
}

const HANDLER_FAILED = {
  statusCode: 400,
  body: {
    code: "SIGNUP_HANDLER_FAILED",
    message: "We could not finish creating your account. Try again.",
  },
};

describe("validatedSignupFields with a field that is unavailable", () => {
  it.each([
    [
      "a valid value of the required field",
      [{ module: "closed", value: [UNAVAILABLE_CONSENT] }],
      { "closed.terms": 1 },
    ],
    [
      "an optional field without a value",
      [{ module: "closed", value: [UNAVAILABLE_OPTIONAL] }],
      {},
    ],
    [
      "an optional field when the request has no sign-up fields",
      [{ module: "closed", value: [UNAVAILABLE_OPTIONAL] }],
      undefined,
    ],
    [
      "an optional field with a value",
      [{ module: "closed", value: [UNAVAILABLE_OPTIONAL] }],
      { "closed.note": "hello" },
    ],
    [
      "a field of the last module after available ones",
      [...BOTH, { module: "closed", value: [UNAVAILABLE_OPTIONAL] }],
      VALID,
    ],
    [
      "a field of the first module before available ones",
      [{ module: "closed", value: [UNAVAILABLE_OPTIONAL] }, ...BOTH],
      VALID,
    ],
  ])("refuses with SIGNUP_HANDLER_FAILED: %s", (_name, definitions, values) => {
    const refusal = refusalOf(definitions, values);

    expect(refusal).toBeInstanceOf(APIError);
    expect(refusal).toMatchObject(HANDLER_FAILED);
  });

  it("still names a missing required value first", () => {
    const refusal = refusalOf(
      [{ module: "closed", value: [UNAVAILABLE_CONSENT] }],
      {},
    );

    expect(refusal).toBeInstanceOf(APIError);
    expect(refusal).toMatchObject({
      statusCode: 400,
      body: {
        code: "SIGNUP_FIELD_INVALID",
        message: "Invalid sign-up field",
        fieldId: "closed.terms",
      },
    });
  });

  it("still names an invalid value of another module first", () => {
    expect(
      refusalOf(
        [{ module: "closed", value: [UNAVAILABLE_OPTIONAL] }, ...FIXTURE],
        { "fixture.terms": 2 },
      ),
    ).toMatchObject({
      statusCode: 400,
      body: { code: "SIGNUP_FIELD_INVALID", fieldId: "fixture.company" },
    });
  });
});

describe("validatedSignupFields when every field is available", () => {
  it("returns the values of each module", () => {
    expect(
      validatedSignupFields({
        definitions: BOTH,
        values: { ...VALID, "extra.size": "m" },
      }),
    ).toEqual(
      new Map([
        ["fixture", { "fixture.company": "Acme", "fixture.terms": 2 }],
        ["extra", { "extra.size": "m" }],
      ]),
    );
  });
});

describe("hasRequiredSignupField", () => {
  it("is true when an enabled module declares a required field", () => {
    expect(hasRequiredSignupField(FIXTURE)).toBe(true);
    expect(hasRequiredSignupField(BOTH)).toBe(true);
  });

  it("is false when every declared field is optional", () => {
    expect(
      hasRequiredSignupField([{ module: "extra", value: EXTRA_FIELDS }]),
    ).toBe(false);
  });

  it("is false when no module declares fields", () => {
    expect(hasRequiredSignupField([])).toBe(false);
    expect(hasRequiredSignupField([{ module: "extra", value: [] }])).toBe(
      false,
    );
  });
});
