const WIDTHS = { phone: 390, tablet: 800, laptop: 1100, desktop: 1440 };

const BREAKPOINTS = [
  ["sm", 640],
  ["md", 768],
  ["lg", 1024],
  ["xl", 1280],
] as const;

const DISPLAYS = [
  ["hidden", "none"],
  ["contents", "contents"],
  ["block", "block"],
  ["inline", "inline"],
  ["inline-block", "inline-block"],
  ["flex", "flex"],
  ["inline-flex", "inline-flex"],
  ["table-cell", "table-cell"],
] as const;

export type ScreenWidth = keyof typeof WIDTHS;

function rulesOf(variant: string): string {
  return DISPLAYS.map(
    ([utility, display]) => `.${variant}\\:${utility} { display: ${display}; }`,
  ).join("\n");
}

function displayRules(width: number): string {
  const reached = BREAKPOINTS.filter(([, start]) => width >= start);
  const notReached = BREAKPOINTS.filter(([, start]) => width < start);
  const upTo = notReached.map(([name]) => `max-${name}`).reverse();
  const from = reached.map(([name]) => name);
  const between = from.flatMap((start) =>
    upTo.map((end) => `${start}\\:${end}`),
  );
  return [
    ".hidden { display: none; }",
    ...[...upTo, ...from, ...between].map(rulesOf),
  ].join("\n");
}

// WHY: jsdom loads no Tailwind and ignores media queries, so the display utilities of one
// width are written as plain rules; the queries by role then skip what that width hides.
export function showOn(width: ScreenWidth): () => void {
  const style = document.createElement("style");
  style.textContent = displayRules(WIDTHS[width]);
  document.head.append(style);
  return () => style.remove();
}
