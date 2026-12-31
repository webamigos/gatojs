// @vitest-environment node
import postcss, { type Root } from "postcss";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { InlineAlert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  type Color,
  type Theme,
  compileTheme,
  contrast,
  declaredValue,
  hueOf,
  luminance,
  over,
  parseColor,
  styleOf,
  toHex,
} from "@/test/theme-css";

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

const declaredOnEverything = (css: Root, property: string) => {
  let value: string | undefined;
  css.walkRules("*", (rule) => {
    rule.walkDecls(property, (declaration) => {
      value = declaration.value;
    });
  });
  return value;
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
const warningAlert = createElement(InlineAlert, {
  variant: "warning",
  title: "Warning",
  description: "Details",
});
const warningAlertClasses = classesOf(warningAlert);
const warningTitleChain = classesDownTo(warningAlert, "Warning");
const warningDescriptionChain = classesDownTo(warningAlert, "Details");
const badgeClasses = classesOf(
  createElement(Badge, { variant: "destructive" }, "Error"),
);

const utilities = [
  "bg-card bg-background bg-popover bg-muted bg-secondary bg-accent",
  "bg-destructive border-destructive ring-destructive",
  "text-destructive text-destructive-foreground text-muted-foreground",
  alertClasses,
  ...alertDescriptionChain,
  "text-warning bg-warning border-warning",
  "bg-primary border-primary ring-primary text-primary text-primary-foreground",
  "bg-primary-strong bg-info text-info-foreground outline-ring",
  ...warningTitleChain,
  ...warningDescriptionChain,
  badgeClasses,
].join(" ");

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
    ["color-mix(in oklch, #ff0000, #0000ff)", "#ba00c2"],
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
    css = await compileTheme({ classes: utilities });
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
      ["text-primary", "bg-card"],
      ["text-primary", "bg-background"],
      ["text-primary", "bg-popover"],
      ["text-primary-foreground", "bg-primary"],
      ["text-primary-foreground", "bg-primary-strong"],
      ["text-info-foreground", "bg-info"],
      ["text-warning", "bg-card"],
      ["text-warning", "bg-background"],
      ["text-warning", "bg-popover"],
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

    it.each(["bg-card", "bg-background", "bg-popover"])(
      "the default focus outline on %s has a contrast of at least 3",
      (surface) => {
        const outline = styleOf(css, theme, "outline-ring", "outline-color");
        const base = declaredOnEverything(css, "outline-color");

        expect(base).toBe("var(--ring)");
        expect(contrast(outline, background(surface))).toBeGreaterThanOrEqual(
          3,
        );
      },
    );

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

    it.each([
      ["title", "bg-card", warningTitleChain],
      ["title", "bg-background", warningTitleChain],
      ["description", "bg-card", warningDescriptionChain],
      ["description", "bg-background", warningDescriptionChain],
    ])(
      "the %s of a warning alert over %s has a contrast of at least 4.5",
      (_, surface, chain) => {
        const tint = background(warningAlertClasses);

        expect(tint.alpha).toBeLessThan(1);
        expect(
          contrast(
            inheritedTextColor(css, theme, chain),
            over(tint, background(surface)),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      },
    );
  });
});

describe("--destructive #0000ff and --destructive-text #00ff00", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme({
      classes: utilities,
      projectTheme:
        ":root, .dark { --destructive: #0000ff; --destructive-text: #00ff00; }\n",
    });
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
    css = await compileTheme({
      classes: utilities,
      projectTheme: ":root { --destructive: #7a1fa2; }\n",
    });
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

describe("--warning #0000ff and --warning-text #00ff00", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme({
      classes: utilities,
      projectTheme:
        ":root, .dark { --warning: #0000ff; --warning-text: #00ff00; }\n",
    });
  }, 60_000);

  it.each<[Theme, string, string, string]>([
    ["light", "text-warning", "color", "#00ff00"],
    ["dark", "text-warning", "color", "#00ff00"],
    ["light", "bg-warning", "background-color", "#0000ff"],
    ["dark", "bg-warning", "background-color", "#0000ff"],
    ["light", "border-warning", "border-color", "#0000ff"],
    ["dark", "border-warning", "border-color", "#0000ff"],
  ])("in %s, %s sets %s to %s", (theme, utility, property, expected) => {
    expect(toHex(styleOf(css, theme, utility, property))).toBe(expected);
  });
});

describe("project that sets only --warning to #7a1fa2", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme({
      classes: utilities,
      projectTheme: ":root { --warning: #7a1fa2; }\n",
    });
  }, 60_000);

  it("the light text has the hue of #7a1fa2 and is darker than it", () => {
    const text = styleOf(css, "light", "text-warning", "color");
    const hueOfProjectColor = 312.52;
    const luminanceOfProjectColor = 0.0773;

    expect(Math.abs(hueOf(text) - hueOfProjectColor)).toBeLessThan(1);
    expect(luminance(text)).toBeLessThan(luminanceOfProjectColor - 0.01);
  });

  it("the dark text is #7a1fa2", () => {
    expect(toHex(styleOf(css, "dark", "text-warning", "color"))).toBe(
      "#7a1fa2",
    );
  });
});

describe("project that sets only --primary to #7a1fa2", () => {
  let css: Root;

  beforeAll(async () => {
    css = await compileTheme({
      classes: utilities,
      projectTheme: ":root { --primary: #7a1fa2; }\n",
    });
  }, 60_000);

  it.each<[Theme, string, string]>([
    ["light", "bg-primary", "background-color"],
    ["dark", "bg-primary", "background-color"],
    ["light", "border-primary", "border-color"],
    ["dark", "border-primary", "border-color"],
    ["light", "text-primary", "color"],
  ])("in %s, %s sets %s to #7a1fa2", (theme, utility, property) => {
    expect(toHex(styleOf(css, theme, utility, property))).toBe("#7a1fa2");
  });

  it("the dark text has the hue of #7a1fa2 and is lighter than it", () => {
    const text = styleOf(css, "dark", "text-primary", "color");
    const hueOfProjectColor = 312.52;
    const luminanceOfProjectColor = 0.0773;

    expect(Math.abs(hueOf(text) - hueOfProjectColor)).toBeLessThan(1);
    expect(luminance(text)).toBeGreaterThan(luminanceOfProjectColor + 0.01);
  });
});
