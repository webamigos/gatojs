import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  applyGatoConfig,
  brandingProblems,
  GatoConfigError,
  gatoConfigProblems,
  type GatoBranding,
  type GatoConfig,
} from "../gato-config";

const LOGO = { src: "/mail-logo.png", alt: "Acme", width: 200, height: 50 };

function withEmail(email: NonNullable<GatoBranding["email"]>): GatoConfig {
  return { branding: { email } };
}

function withLogoSrc(src: string): GatoConfig {
  return withEmail({ logo: { ...LOGO, src } });
}

function withAccent(accent: string): GatoConfig {
  return withEmail({ colors: { accent } });
}

function withFooter(footer: Record<string, string>): GatoConfig {
  return withEmail({ footer });
}

const SRC_MESSAGE =
  'branding.email.logo.src: must be an https:// URL or start with a single "/": ';

describe("brandingProblems: email block valid", () => {
  it("an empty email block has no problems", () => {
    expect(brandingProblems(withEmail({}))).toEqual([]);
  });

  it("a full email block has no problems", () => {
    expect(
      brandingProblems(
        withEmail({
          logo: LOGO,
          colors: {
            background: "#f6f9fc",
            surface: "#ffffff",
            text: "#525f7f",
            muted: "#8898aa",
            accent: "#0a7cff",
            border: "#e6ebf1",
          },
          footer: { pl: "Acme Sp. z o.o.", en: "Acme Inc" },
        }),
      ),
    ).toEqual([]);
  });

  it("an https logo src has no problems", () => {
    expect(
      brandingProblems(withLogoSrc("https://cdn.example.com/l.png")),
    ).toEqual([]);
  });

  it("a path logo src has no problems", () => {
    expect(brandingProblems(withLogoSrc("/mail-logo.png"))).toEqual([]);
  });

  it("an app logo together with an email block has no problems", () => {
    expect(
      brandingProblems({
        branding: {
          logo: { src: "/logo.svg", alt: "Acme", width: 120, height: 32 },
          email: { logo: LOGO },
        },
      }),
    ).toEqual([]);
  });
});

describe("brandingProblems: email colors", () => {
  it("a named color is rejected", () => {
    expect(brandingProblems(withAccent("blue"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: blue",
    ]);
  });

  it("a 3-digit color is rejected", () => {
    expect(brandingProblems(withAccent("#fff"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: #fff",
    ]);
  });

  it("a 7-digit color is rejected", () => {
    expect(brandingProblems(withAccent("#1234567"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: #1234567",
    ]);
  });

  it("a 6-digit color without the hash is rejected", () => {
    expect(brandingProblems(withAccent("0a7cff"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: 0a7cff",
    ]);
  });

  it("a color with a non-hex digit is rejected", () => {
    expect(brandingProblems(withAccent("#0a7cfg"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: #0a7cfg",
    ]);
  });

  it("an rgb() color is rejected", () => {
    expect(brandingProblems(withAccent("rgb(0,0,0)"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: rgb(0,0,0)",
    ]);
  });

  it("a color with trailing text is rejected", () => {
    expect(brandingProblems(withAccent("#0a7cff;"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: #0a7cff;",
    ]);
  });

  it("a color with a leading space is rejected", () => {
    expect(brandingProblems(withAccent(" #0a7cff"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color:  #0a7cff",
    ]);
  });

  it("an empty color is rejected", () => {
    expect(brandingProblems(withAccent(""))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: ",
    ]);
  });

  it("the problem names the color that is wrong", () => {
    expect(
      brandingProblems(withEmail({ colors: { surface: "white" } })),
    ).toEqual([
      "branding.email.colors.surface: must be a #rrggbb color: white",
    ]);
  });

  it("two wrong colors give two problems", () => {
    expect(
      brandingProblems(withEmail({ colors: { text: "#abc", border: "gray" } })),
    ).toHaveLength(2);
  });

  test.prop([fc.stringMatching(/^#[0-9a-f]{6}$/)])(
    "every #rrggbb color is accepted",
    (hex) => {
      expect(brandingProblems(withAccent(hex))).toEqual([]);
    },
  );

  test.prop([
    fc
      .string({ maxLength: 12 })
      .filter((value) => !/^#[0-9a-fA-F]{6}$/.test(value)),
  ])("every string that is not #rrggbb is rejected with its value", (value) => {
    expect(brandingProblems(withAccent(value))).toEqual([
      `branding.email.colors.accent: must be a #rrggbb color: ${value}`,
    ]);
  });
});

describe("brandingProblems: email logo src", () => {
  it("an http URL is rejected", () => {
    expect(brandingProblems(withLogoSrc("http://x.example/l.png"))).toEqual([
      `${SRC_MESSAGE}http://x.example/l.png`,
    ]);
  });

  it("a protocol-relative src is rejected", () => {
    expect(brandingProblems(withLogoSrc("//x.example/l.png"))).toEqual([
      `${SRC_MESSAGE}//x.example/l.png`,
    ]);
  });

  it("a relative src is rejected", () => {
    expect(brandingProblems(withLogoSrc("logo.png"))).toEqual([
      `${SRC_MESSAGE}logo.png`,
    ]);
  });

  it("an empty src is rejected", () => {
    expect(brandingProblems(withLogoSrc(""))).toEqual([SRC_MESSAGE]);
  });

  it("a data URL is rejected", () => {
    expect(brandingProblems(withLogoSrc("data:image/png;base64,AAAA"))).toEqual(
      [`${SRC_MESSAGE}data:image/png;base64,AAAA`],
    );
  });

  it("a javascript URL is rejected", () => {
    expect(brandingProblems(withLogoSrc("javascript:alert(1)"))).toEqual([
      `${SRC_MESSAGE}javascript:alert(1)`,
    ]);
  });

  test.prop([fc.stringMatching(/^[a-z0-9.\-/]{1,20}$/)])(
    "every https URL is accepted",
    (rest) => {
      expect(brandingProblems(withLogoSrc(`https://${rest}`))).toEqual([]);
    },
  );

  test.prop([
    fc
      .string({ maxLength: 20 })
      .filter(
        (value) =>
          !value.startsWith("https://") &&
          !(value.startsWith("/") && !value.startsWith("//")),
      ),
  ])(
    "every src that is neither https nor a single-slash path is rejected",
    (src) => {
      expect(brandingProblems(withLogoSrc(src))).toEqual([
        `${SRC_MESSAGE}${src}`,
      ]);
    },
  );
});

describe("brandingProblems: email logo alt and size", () => {
  function withLogo(overrides: Partial<typeof LOGO>): GatoConfig {
    return withEmail({ logo: { ...LOGO, ...overrides } });
  }

  it.each(["", "  ", "\t\n"])("alt %j is rejected as blank", (alt) => {
    expect(brandingProblems(withLogo({ alt }))).toEqual([
      "branding.email.logo.alt: must not be blank",
    ]);
  });

  it("width 0 is rejected", () => {
    expect(brandingProblems(withLogo({ width: 0 }))).toEqual([
      "branding.email.logo.width: must be a positive integer: 0",
    ]);
  });

  it("height -1 is rejected", () => {
    expect(brandingProblems(withLogo({ height: -1 }))).toEqual([
      "branding.email.logo.height: must be a positive integer: -1",
    ]);
  });

  it("width 1.5 is rejected", () => {
    expect(brandingProblems(withLogo({ width: 1.5 }))).toEqual([
      "branding.email.logo.width: must be a positive integer: 1.5",
    ]);
  });

  it("height 0 is rejected", () => {
    expect(brandingProblems(withLogo({ height: 0 }))).toEqual([
      "branding.email.logo.height: must be a positive integer: 0",
    ]);
  });

  it("width 1 and height 1 are accepted", () => {
    expect(brandingProblems(withLogo({ width: 1, height: 1 }))).toEqual([]);
  });
});

describe("brandingProblems: email footer", () => {
  it("a footer of 300 characters is accepted", () => {
    expect(brandingProblems(withFooter({ en: "a".repeat(300) }))).toEqual([]);
  });

  it("a footer of 301 characters is rejected naming the locale", () => {
    expect(brandingProblems(withFooter({ en: "a".repeat(301) }))).toEqual([
      "branding.email.footer.en: must be at most 300 characters",
    ]);
  });

  it("a footer with < is rejected", () => {
    expect(brandingProblems(withFooter({ pl: "Acme <b>" }))).toEqual([
      "branding.email.footer.pl: must be plain text without < or >",
    ]);
  });

  it("a footer with > is rejected", () => {
    expect(brandingProblems(withFooter({ en: "a > b" }))).toEqual([
      "branding.email.footer.en: must be plain text without < or >",
    ]);
  });

  it("a footer for a locale the project does not have is rejected", () => {
    expect(
      brandingProblems(withFooter({ "not-a-locale": "Acme GmbH" })),
    ).toEqual([
      "branding.email.footer.not-a-locale: unknown locale: not-a-locale",
    ]);
  });

  it("a footer for each project locale is accepted", () => {
    expect(
      brandingProblems(withFooter({ pl: "Acme Sp. z o.o.", en: "Acme Inc" })),
    ).toEqual([]);
  });

  it("a long footer with a bracket reports both rules for that locale", () => {
    const problems = brandingProblems(
      withFooter({ en: `<${"a".repeat(300)}` }),
    );
    expect(problems).toHaveLength(2);
    expect(problems).toEqual(
      expect.arrayContaining([
        "branding.email.footer.en: must be at most 300 characters",
        "branding.email.footer.en: must be plain text without < or >",
      ]),
    );
  });

  test.prop([fc.stringMatching(/^[a-zA-Z0-9 .,]{0,300}$/)])(
    "any plain text of at most 300 characters is accepted",
    (text) => {
      expect(brandingProblems(withFooter({ en: text }))).toEqual([]);
    },
  );

  test.prop([
    fc.stringMatching(/^[a-zA-Z0-9 ]{0,20}$/),
    fc.constantFrom("<", ">"),
    fc.stringMatching(/^[a-zA-Z0-9 ]{0,20}$/),
  ])("any text with a bracket is rejected", (before, bracket, after) => {
    expect(
      brandingProblems(withFooter({ pl: `${before}${bracket}${after}` })),
    ).toEqual(["branding.email.footer.pl: must be plain text without < or >"]);
  });
});

describe("gatoConfigProblems and applyGatoConfig with email branding", () => {
  it("gatoConfigProblems reports an email branding problem", () => {
    expect(gatoConfigProblems([], withAccent("blue"))).toEqual([
      "branding.email.colors.accent: must be a #rrggbb color: blue",
    ]);
  });

  it("applyGatoConfig throws GatoConfigError naming the email problem", () => {
    expect(() => applyGatoConfig([], withAccent("#fff"))).toThrow(
      new GatoConfigError([
        "branding.email.colors.accent: must be a #rrggbb color: #fff",
      ]),
    );
  });

  it("a valid email block adds no problems to a config", () => {
    expect(gatoConfigProblems([], withEmail({ logo: LOGO }))).toEqual([]);
  });
});
