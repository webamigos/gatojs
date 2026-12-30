import type { Page } from "@playwright/test";
import type { AxeResults } from "axe-core";

export interface StoryView {
  story: string;
  theme: "light" | "dark";
  locale: "en" | "pl";
}

export interface StoryProblem extends StoryView {
  rule: string;
  element: string;
  detail: string;
}

declare global {
  interface Window {
    axe: typeof import("axe-core");
    __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } };
  }
}

const STORY_TIMEOUT_MS = 20_000;
const WCAG_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22a",
  "wcag22aa",
];
const WITHOUT_ANIMATIONS =
  "*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }";

function addressOf({ story, theme, locale }: StoryView): string {
  const globals = `theme:${theme};locale:${locale};a11y.manual:!true`;
  return `/iframe.html?id=${story}&viewMode=story&globals=${globals}`;
}

async function untilRendered(page: Page): Promise<string> {
  const phase = await page.waitForFunction(
    () => {
      const current = window.__STORYBOOK_PREVIEW__?.currentRender?.phase ?? "";
      const isDone = ["finished", "errored", "aborted"].includes(current);
      return isDone && current;
    },
    undefined,
    { timeout: STORY_TIMEOUT_MS },
  );
  return String(await phase.jsonValue());
}

function violationsOf(page: Page): Promise<AxeResults["violations"]> {
  return page.evaluate(async (tags) => {
    const { violations } = await window.axe.run(document, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations"],
    });
    return violations;
  }, WCAG_TAGS);
}

export async function checkStory(
  page: Page,
  baseUrl: string,
  axeFile: string,
  view: StoryView,
): Promise<StoryProblem[]> {
  const problems: StoryProblem[] = [];
  const report = (rule: string, element: string, detail: string) =>
    problems.push({ ...view, rule, element, detail: detail.split("\n")[0] });

  page.on("console", (message) => {
    if (message.type() === "error") {
      report("console-error", "page", message.text());
    }
  });
  page.on("pageerror", (error) => report("page-error", "page", error.message));

  await page.goto(`${baseUrl}${addressOf(view)}`);
  await page.addStyleTag({ content: WITHOUT_ANIMATIONS });
  const phase = await untilRendered(page);
  if (phase !== "finished") {
    const text = await page.locator("#error-message").textContent();
    report("story-error", "page", text ?? phase);
    return problems;
  }

  const shown = await page.evaluate(() => ({
    locale: document.documentElement.lang,
    theme: document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
  }));
  if (shown.locale !== view.locale || shown.theme !== view.theme) {
    report("toolbar", "html", `shows ${shown.locale} ${shown.theme}`);
  }

  await page.addScriptTag({ path: axeFile });
  for (const { id, nodes } of await violationsOf(page)) {
    for (const { target, any, all, none } of nodes) {
      const [first] = [...any, ...all, ...none];
      report(id, target.join(" "), first?.message ?? "");
    }
  }
  return problems;
}
