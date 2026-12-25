import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";
import postcss, {
  type AtRule,
  type ChildNode,
  type Container,
  type Declaration,
  type Root,
  type Rule,
} from "postcss";

type Triple = [number, number, number];
export type Color = { rgb: Triple; alpha: number };
export type Theme = "light" | "dark";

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

export const hueOf = ({ rgb }: Color): number => {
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

export const parseColor = (value: string): Color => {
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

export const over = (top: Color, bottom: Color): Color => ({
  rgb: top.rgb.map(
    (channel, index) =>
      channel * top.alpha + bottom.rgb[index] * (1 - top.alpha),
  ) as Triple,
  alpha: 1,
});

export const luminance = ({ rgb }: Color): number => {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (text: Color, background: Color): number => {
  const [darker, lighter] = [
    luminance(over(text, background)),
    luminance(background),
  ].sort((left, right) => left - right);
  return (lighter + 0.05) / (darker + 0.05);
};

export const toHex = ({ rgb }: Color): string =>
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

const replaceVars = (
  value: string,
  lookup: (name: string) => string,
): string => {
  const resolved = value.replace(/var\((--[\w-]+)\)/g, (_, name: string) =>
    lookup(name),
  );
  if (resolved.includes("var(")) {
    throw new Error(`Unsupported var(): ${value}`);
  }
  return resolved;
};

const resolveVars = (value: string, tokens: Map<string, string>): string =>
  replaceVars(value, (name) => {
    const token = tokens.get(name);
    if (token === undefined) {
      throw new Error(`Undefined token ${name}`);
    }
    return resolveVars(token, tokens);
  });

export const declaredValue = (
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

export const styleOf = (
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

export const compileTheme = async ({
  projectTheme = "",
  classes = "",
  sources = [],
}: {
  projectTheme?: string;
  classes?: string;
  sources?: string[];
}): Promise<Root> => {
  const cacheDir = path.join(repoRoot, "node_modules/.cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const workDir = fs.mkdtempSync(path.join(cacheDir, "theme-contrast-"));
  try {
    fs.mkdirSync(path.join(workDir, "app"));
    fs.copyFileSync(globalsPath, path.join(workDir, "app/globals.css"));
    fs.writeFileSync(path.join(workDir, "theme.css"), projectTheme);
    fs.writeFileSync(path.join(workDir, "classes.html"), classes);
    const sourceRules = [
      "./classes.html",
      ...sources.map((source) => path.join(repoRoot, source)),
    ].map((source) => `@source "${source}";`);
    const from = path.join(workDir, "entry.css");
    const result = await postcss([
      tailwindcss({ base: workDir, optimize: false }),
    ]).process(['@import "./app/globals.css";', ...sourceRules].join("\n"), {
      from,
    });
    return postcss.parse(result.css);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

const isPlainRule = (rule: Rule): boolean => {
  let parent = rule.parent;
  while (parent && parent.type !== "root") {
    const wrapper = parent as AtRule;
    if (
      wrapper.type !== "atrule" ||
      !["layer", "supports"].includes(wrapper.name)
    ) {
      return false;
    }
    parent = parent.parent;
  }
  return true;
};

const declaredOn = (
  css: Root,
  element: Element,
  property: string,
): string | undefined => {
  const inline = (element as HTMLElement).style.getPropertyValue(property);
  if (inline) {
    return inline;
  }
  const layered: string[] = [];
  const unlayered: string[] = [];
  css.walkRules((rule) => {
    const values = appliedDeclarations(rule)
      .filter((decl) => decl.prop === property)
      .map((decl) => decl.value);
    if (
      values.length > 0 &&
      isPlainRule(rule) &&
      rule.selectors.some(
        (selector) =>
          !/::|:host|:-/.test(selector) && element.matches(selector),
      )
    ) {
      (rule.parent?.type === "root" ? unlayered : layered).push(...values);
    }
  });
  return [...layered, ...unlayered].at(-1);
};

const resolveOn = (
  css: Root,
  element: Element,
  value: string,
  resolving: string[] = [],
): string =>
  replaceVars(value, (name) => {
    if (resolving.includes(name)) {
      throw new Error(`${name} refers to itself on <${element.localName}>`);
    }
    let owner: Element | null = element;
    while (owner) {
      const declared = declaredOn(css, owner, name);
      if (declared !== undefined) {
        return resolveOn(
          css,
          owner,
          declared,
          owner === element ? [...resolving, name] : [name],
        );
      }
      owner = owner.parentElement;
    }
    throw new Error(`Undefined token ${name}`);
  });

export const tokenOn = (css: Root, element: Element, name: string): string =>
  resolveOn(css, element, `var(${name})`);

export const colorOn = (
  css: Root,
  element: Element,
  property: string,
): Color => {
  const value = declaredOn(css, element, property);
  if (value === undefined) {
    throw new Error(`No ${property} on <${element.localName}>`);
  }
  return parseColor(resolveOn(css, element, value));
};

export const textColorOn = (css: Root, element: Element): Color => {
  const declared = declaredOn(css, element, "color");
  if (declared !== undefined && declared !== "inherit") {
    return colorOn(css, element, "color");
  }
  if (!element.parentElement) {
    throw new Error("No element sets the text color");
  }
  return textColorOn(css, element.parentElement);
};
