// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";
import postcss, {
  type ChildNode,
  type Container,
  type Declaration,
  type Root,
  type Rule,
} from "postcss";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { InlineAlert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";

type Triple = [number, number, number];
type Color = { rgb: Triple; alpha: number };
type Theme = "light" | "dark";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const globalsPath = path.join(repoRoot, "src/app/globals.css");

const splitTopLevel = (text: string, separator: RegExp): string[] => {
  const parts = [""];
  let depth = 0;
  for (const char of text) {
    depth += Number(char === "(") - Number(char === ")");
    if (depth === 0 && separator.test(char)) {
      parts.push("");
    } else {
      parts[parts.length - 1] += char;
    }
  }
  return parts.map((part) => part.trim()).filter(Boolean);
};

const toLinear = (channel: number): number =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

const toGamma = (channel: number): number => {
  const clamped = Math.min(1, Math.max(0, channel));
  return clamped <= 0.0031308
    ? clamped * 12.92
    : 1.055 * clamped ** (1 / 2.4) - 0.055;
};

const toOklab = (rgb: Triple): Triple => {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const fromOklab = ([lightness, a, b]: Triple): Triple => {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};

const chromaOf = ([, a, b]: Triple): number => Math.hypot(a, b);

const hueOf = ({ rgb }: Color): number => {
  const [, a, b] = toOklab(rgb);
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
};

const mixOklab = (first: Color, second: Color, share: number): Color => {
  const alpha = first.alpha * share + second.alpha * (1 - share);
  const end = toOklab(second.rgb);
  const mixed = toOklab(first.rgb).map(
    (channel, index) =>
      (channel * first.alpha * share +
        end[index] * second.alpha * (1 - share)) /
      alpha,
  ) as Triple;
  return { rgb: fromOklab(mixed), alpha };
};

const mixOklch = (first: Color, second: Color, share: number): Color => {
  const alpha = first.alpha * share + second.alpha * (1 - share);
  const start = toOklab(first.rgb);
  const end = toOklab(second.rgb);
  const premultiplied = (from: number, to: number): number =>
    (from * first.alpha * share + to * second.alpha * (1 - share)) / alpha;
  const startHue = chromaOf(start) < 1e-4 ? hueOf(second) : hueOf(first);
  const endHue = chromaOf(end) < 1e-4 ? startHue : hueOf(second);
  const shorterArc = ((endHue - startHue + 540) % 360) - 180;
  const hue = ((startHue + shorterArc * (1 - share)) * Math.PI) / 180;
  const chroma = premultiplied(chromaOf(start), chromaOf(end));
  return {
    rgb: fromOklab([
      premultiplied(start[0], end[0]),
      chroma * Math.cos(hue),
      chroma * Math.sin(hue),
    ]),
    alpha,
  };
};

const mixers = new Map([
  ["in oklab", mixOklab],
  ["in oklch", mixOklch],
]);

const parseMixPart = (part: string): { color: Color; share?: number } => {
  const tokens = splitTopLevel(part, /\s/);
  const percentage = tokens.find((token) => /^[\d.]+%$/.test(token));
  return {
    color: parseColor(tokens.filter((token) => token !== percentage).join(" ")),
    share: percentage ? Number.parseFloat(percentage) / 100 : undefined,
  };
};

const parseColorMix = (value: string): Color => {
  const [method, ...parts] = splitTopLevel(
    value.slice("color-mix(".length, -1),
    /,/,
  );
  const mix = mixers.get(method);
  if (!mix || parts.length !== 2) {
    throw new Error(`Unsupported color-mix: ${value}`);
  }
  const [first, second] = parts.map(parseMixPart);
  const share = first.share ?? 1 - (second.share ?? 0.5);
  if (second.share !== undefined && Math.abs(share + second.share - 1) > 1e-9) {
    throw new Error(`Shares do not add up to 100%: ${value}`);
  }
  return mix(first.color, second.color, share);
};

const parseColor = (value: string): Color => {
  const color = value.trim().toLowerCase();
  if (color === "transparent") {
    return { rgb: [0, 0, 0], alpha: 0 };
  }
  if (color === "white") {
    return { rgb: [1, 1, 1], alpha: 1 };
  }
  if (color === "black") {
    return { rgb: [0, 0, 0], alpha: 1 };
  }
  if (color.startsWith("color-mix(")) {
    return parseColorMix(color);
  }
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/.exec(color)?.[1];
  if (!hex) {
    throw new Error(`Unsupported color: ${value}`);
  }
  const digits = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
  return {
    rgb: [0, 2, 4].map(
      (start) => Number.parseInt(digits.slice(start, start + 2), 16) / 255,
    ) as Triple,
    alpha: 1,
  };
};

const over = (top: Color, bottom: Color): Color => ({
  rgb: top.rgb.map(
    (channel, index) =>
      channel * top.alpha + bottom.rgb[index] * (1 - top.alpha),
  ) as Triple,
  alpha: 1,
});

const luminance = ({ rgb }: Color): number => {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (text: Color, background: Color): number => {
  const [darker, lighter] = [
    luminance(over(text, background)),
    luminance(background),
  ].sort((left, right) => left - right);
  return (lighter + 0.05) / (darker + 0.05);
};

const toHex = ({ rgb }: Color): string =>
  `#${rgb
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const appliedDeclarations = (container: Container<ChildNode>): Declaration[] =>
  (container.nodes ?? []).flatMap((node) => {
    if (node.type === "decl") {
      return [node];
    }
    return node.type === "atrule" && node.name === "supports"
      ? appliedDeclarations(node as Container<ChildNode>)
      : [];
  });

const rulesMatching = (css: Root, wanted: string[]): Rule[] => {
  const rules: Rule[] = [];
  css.walkRules((rule) => {
    if (
      rule.selectors.some((selector) =>
        wanted.includes(selector.replaceAll("\\", "")),
      )
    ) {
      rules.push(rule);
    }
  });
  return rules;
};

const readTokens = (css: Root, theme: Theme): Map<string, string> => {
  const rules = rulesMatching(
    css,
    theme === "dark" ? [":root", ".dark"] : [":root"],
  );
  const isLayered = (rule: Rule) => rule.parent?.type === "atrule";
  return new Map(
    [
      ...rules.filter(isLayered),
      ...rules.filter((rule) => !isLayered(rule)),
    ].flatMap((rule) =>
      appliedDeclarations(rule).map((decl): [string, string] => [
        decl.prop,
        decl.value,
      ]),
    ),
  );
};

const resolveVars = (value: string, tokens: Map<string, string>): string => {
  const resolved = value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const token = tokens.get(name);
    if (token === undefined) {
      throw new Error(`Undefined token ${name}`);
    }
    return resolveVars(token, tokens);
  });
  if (resolved.includes("var(")) {
    throw new Error(`Unsupported var(): ${value}`);
  }
  return resolved;
};

const declaredValue = (
  css: Root,
  theme: Theme,
  classes: string,
  property: string,
): string | undefined => {
  const selectors = classes
    .split(/\s+/)
    .flatMap((name) =>
      theme === "dark" ? [`.${name}`, `.${name}:is(.dark *)`] : [`.${name}`],
    );
  return rulesMatching(css, selectors)
    .flatMap((rule) => appliedDeclarations(rule))
    .findLast((decl) => decl.prop === property)?.value;
};

const styleOf = (
  css: Root,
  theme: Theme,
  classes: string,
  property: string,
): Color => {
  const value = declaredValue(css, theme, classes, property);
  if (value === undefined) {
    throw new Error(`No ${property} for "${classes}"`);
  }
  return parseColor(resolveVars(value, readTokens(css, theme)));
};

const classesOf = (element: ReactElement): string => {
  const classes = /class="([^"]*)"/.exec(renderToStaticMarkup(element))?.[1];
  if (!classes) {
    throw new Error("The element has no class");
  }
  return classes.replaceAll("&gt;", ">").replaceAll("&amp;", "&");
};

const classesDownTo = (element: ReactElement, text: string): string[] => {
  const markup = renderToStaticMarkup(element);
  const end = markup.indexOf(`>${text}<`);
  if (end === -1) {
    throw new Error(`"${text}" is not rendered`);
  }
  const open: string[] = [];
  for (const [tag, classes] of markup
    .slice(0, end + 1)
    .matchAll(/<\/?[a-z][^>]*?(?:class="([^"]*)"[^>]*)?>/g)) {
    if (tag.startsWith("</")) {
      open.pop();
    } else {
      open.push(classes ?? "");
    }
  }
  return open;
};

const opacityOf = (css: Root, theme: Theme, classes: string): number => {
  const value = declaredValue(css, theme, classes, "opacity") ?? "1";
  const opacity = Number.parseFloat(value) / (value.endsWith("%") ? 100 : 1);
  if (Number.isNaN(opacity)) {
    throw new Error(`Unsupported opacity: ${value}`);
  }
  return opacity;
};

const inheritedTextColor = (
  css: Root,
  theme: Theme,
  chain: string[],
): Color => {
  const owner = chain.findLast(
    (classes) => declaredValue(css, theme, classes, "color") !== undefined,
  );
  const color = styleOf(css, theme, owner ?? "", "color");
  return {
    ...color,
    alpha: chain.reduce(
      (alpha, classes) => alpha * opacityOf(css, theme, classes),
      color.alpha,
    ),
  };
};

const alertClasses = classesOf(
  createElement(InlineAlert, { variant: "destructive", title: "Error" }),
);
const alertDescriptionChain = classesDownTo(
  createElement(InlineAlert, {
    variant: "destructive",
    title: "Error",
    description: "Details",
  }),
  "Details",
);
const badgeClasses = classesOf(
  createElement(Badge, { variant: "destructive" }, "Error"),
);

const utilities = [
  "bg-card bg-background bg-popover bg-muted bg-secondary bg-accent",
  "bg-destructive border-destructive ring-destructive",
  "text-destructive text-destructive-foreground text-muted-foreground",
  alertClasses,
  ...alertDescriptionChain,
  badgeClasses,
].join(" ");

const compileTheme = async (projectTheme: string): Promise<Root> => {
  const cacheDir = path.join(repoRoot, "node_modules/.cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const workDir = fs.mkdtempSync(path.join(cacheDir, "theme-contrast-"));
  try {
    fs.mkdirSync(path.join(workDir, "app"));
    fs.copyFileSync(globalsPath, path.join(workDir, "app/globals.css"));
    fs.writeFileSync(path.join(workDir, "theme.css"), projectTheme);
    fs.writeFileSync(path.join(workDir, "classes.html"), utilities);
    const from = path.join(workDir, "entry.css");
    const result = await postcss([
      tailwindcss({ base: workDir, optimize: false }),
    ]).process('@import "./app/globals.css";\n@source "./classes.html";\n', {
      from,
    });
    return postcss.parse(result.css);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

describe("contrast helper", () => {
  it.each([
    ["#000000", "#ffffff", 21],
    ["#767676", "#ffffff", 4.54],
    ["#e5484d", "#ffffff", 3.91],
  ])("%s on %s has the ratio %d", (text, background, ratio) => {
    expect(contrast(parseColor(text), parseColor(background))).toBeCloseTo(
      ratio,
      2,
    );
  });

  it.each([
    ["color-mix(in oklab, white, black)", "#636363"],
    ["color-mix(in oklab, white 50%, black)", "#636363"],
    ["color-mix(in oklab, #ff0000, black 0%)", "#ff0000"],
    ["color-mix(in oklab, #ff0000 0%, #0000ff)", "#0000ff"],
    ["color-mix(in oklch, #336699 100%, white)", "#336699"],
  ])("%s is %s", (value, expected) => {
    expect(toHex(parseColor(value))).toBe(expected);
  });

  it.each(["oklab", "oklch"])(
    "a fifth of red in %s over white is #ffcccc",
    (space) => {
      const tint = parseColor(
        `color-mix(in ${space}, #ff0000 20%, transparent)`,
      );

      expect(tint.alpha).toBeCloseTo(0.2, 10);
      expect(toHex(over(tint, parseColor("#ffffff")))).toBe("#ffcccc");
    },
  );

  it.each<[Theme, string]>([
    ["light", "#000000"],
    ["dark", "#ffffff"],
  ])(
    "in %s the style of an element with a dark variant is %s",
    (theme, expected) => {
      const css = postcss.parse(
        ":root { --ink: black; } .dark { --paper: white; } .plain { color: var(--ink); } .dark\\:paper:is(.dark *) { color: var(--paper); }",
      );

      expect(toHex(styleOf(css, theme, "plain dark:paper", "color"))).toBe(
        expected,
      );
    },
  );

  it("the chain of a text holds only its open ancestors, from the outside in", () => {
    const element = createElement(
      "div",
      { className: "outer" },
      createElement("p", { className: "sibling" }, "Title"),
      createElement(
        "div",
        null,
        createElement("p", { className: "own" }, "Details"),
      ),
    );

    expect(classesDownTo(element, "Details")).toEqual(["outer", "", "own"]);
  });

  it("the opacity of an ancestor multiplies the opacity of the text", () => {
    const css = postcss.parse(
      ".outer { color: #ff0000; opacity: 50%; } .own { opacity: 0.8; }",
    );
    const color = inheritedTextColor(css, "light", ["outer", "", "own"]);

    expect(toHex(color)).toBe("#ff0000");
    expect(color.alpha).toBeCloseTo(0.4, 10);
  });

  it("red has the OKLCH hue 29.23 of the CSS Color specification", () => {
    expect(hueOf(parseColor("#ff0000"))).toBeCloseTo(29.23, 1);
  });
});

describe("shipped theme", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme("");
  }, 60_000);

  describe.each<Theme>(["light", "dark"])("%s", (theme) => {
    const color = (classes: string) => styleOf(css, theme, classes, "color");
    const background = (classes: string) =>
      styleOf(css, theme, classes, "background-color");

    it.each([
      ["text-destructive", "bg-card"],
      ["text-destructive", "bg-background"],
      ["text-destructive", "bg-popover"],
      ["text-destructive", "bg-muted"],
      ["text-destructive-foreground", "bg-destructive"],
      ["text-muted-foreground", "bg-card"],
      ["text-muted-foreground", "bg-background"],
      ["text-muted-foreground", "bg-popover"],
      ["text-muted-foreground", "bg-muted"],
      ["text-muted-foreground", "bg-secondary"],
      ["text-muted-foreground", "bg-accent"],
    ])("%s on %s has a contrast of at least 4.5", (text, surface) => {
      expect(contrast(color(text), background(surface))).toBeGreaterThanOrEqual(
        4.5,
      );
    });

    it.each([
      ["alert", "bg-card", alertClasses],
      ["alert", "bg-background", alertClasses],
      ["badge", "bg-card", badgeClasses],
    ])(
      "the text of a destructive %s over %s has a contrast of at least 4.5",
      (_, surface, classes) => {
        const tint = background(classes);

        expect(tint.alpha).toBeLessThan(1);
        expect(
          contrast(color(classes), over(tint, background(surface))),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );

    it.each(["bg-card", "bg-background"])(
      "the description of a destructive alert over %s has a contrast of at least 4.5 with its opacity",
      (surface) => {
        const description = inheritedTextColor(
          css,
          theme,
          alertDescriptionChain,
        );

        expect(
          contrast(
            description,
            over(background(alertClasses), background(surface)),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );
  });
});

describe("--destructive #0000ff and --destructive-text #00ff00", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme(
      ":root, .dark { --destructive: #0000ff; --destructive-text: #00ff00; }\n",
    );
  }, 60_000);

  it.each<[Theme, string, string, string]>([
    ["light", "text-destructive", "color", "#00ff00"],
    ["dark", "text-destructive", "color", "#00ff00"],
    ["light", "bg-destructive", "background-color", "#0000ff"],
    ["dark", "bg-destructive", "background-color", "#0000ff"],
    ["light", "border-destructive", "border-color", "#0000ff"],
    ["dark", "border-destructive", "border-color", "#0000ff"],
    ["light", "ring-destructive", "--tw-ring-color", "#0000ff"],
    ["dark", "ring-destructive", "--tw-ring-color", "#0000ff"],
  ])("in %s, %s sets %s to %s", (theme, utility, property, expected) => {
    expect(toHex(styleOf(css, theme, utility, property))).toBe(expected);
  });
});

describe("project that sets only --destructive to #7a1fa2", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme(":root { --destructive: #7a1fa2; }\n");
  }, 60_000);

  it("the light text is #7a1fa2", () => {
    expect(toHex(styleOf(css, "light", "text-destructive", "color"))).toBe(
      "#7a1fa2",
    );
  });

  it("the dark text has the hue of #7a1fa2 and is lighter than it", () => {
    const text = styleOf(css, "dark", "text-destructive", "color");
    const hueOfProjectColor = 312.52;
    const luminanceOfProjectColor = 0.0773;

    expect(Math.abs(hueOf(text) - hueOfProjectColor)).toBeLessThan(1);
    expect(luminance(text)).toBeGreaterThan(luminanceOfProjectColor + 0.01);
  });
});
