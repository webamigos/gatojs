/* eslint-disable no-console -- a command-line script: the console is its output */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import path from "node:path";
import { chromium, type Browser } from "@playwright/test";
import {
  ACCEPTED_VIOLATIONS,
  type AcceptedViolation,
} from "./accepted-violations";
import { checkStory, type StoryProblem, type StoryView } from "./check-story";
import { themeProblems } from "./check-theme";
import { serveDirectory } from "./static-server";

const BUILD = path.resolve(import.meta.dirname, "../dist");
const AXE_FILE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const LOOKS = [
  { theme: "light", locale: "en" },
  { theme: "dark", locale: "en" },
  { theme: "light", locale: "pl" },
] as const;
const MAX_PAGES = 6;

interface IndexEntry {
  id: string;
  type: "story" | "docs";
}

function storyIds(): string[] {
  const index = JSON.parse(
    readFileSync(path.join(BUILD, "index.json"), "utf8"),
  ) as { entries: Record<string, IndexEntry> };
  return Object.values(index.entries)
    .filter(({ type }) => type === "story")
    .map(({ id }) => id);
}

function accepts(
  { rule, theme, stories, element, detail }: AcceptedViolation,
  problem: StoryProblem,
): boolean {
  return (
    rule === problem.rule &&
    (theme === undefined || theme === problem.theme) &&
    (stories === undefined || stories.test(problem.story)) &&
    (element === undefined || element.test(problem.element)) &&
    (detail === undefined || detail.test(problem.detail))
  );
}

async function checkInNewPage(
  browser: Browser,
  url: string,
  view: StoryView,
): Promise<StoryProblem[]> {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
    return await checkStory(await context.newPage(), url, AXE_FILE, view);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return [{ ...view, rule: "not-checked", element: "page", detail }];
  } finally {
    await context.close();
  }
}

async function checkAll(
  views: StoryView[],
): Promise<{ found: StoryProblem[]; theme: string[] }> {
  const server = await serveDirectory(BUILD);
  const browser = await chromium.launch();
  const waiting = [...views];
  const problems: StoryProblem[] = [];

  async function work(): Promise<void> {
    for (let view = waiting.shift(); view; view = waiting.shift()) {
      problems.push(...(await checkInNewPage(browser, server.url, view)));
    }
  }

  try {
    const pages = Math.min(MAX_PAGES, availableParallelism());
    await Promise.all(Array.from({ length: pages }, work));
    const theme = await themeProblems(browser, server.url);
    return { found: problems, theme };
  } finally {
    await browser.close();
    server.close();
  }
}

const views = storyIds().flatMap((story) =>
  LOOKS.map((look) => ({ story, ...look })),
);
const { found, theme } = await checkAll(views);
const refused = found
  .filter(
    (problem) =>
      !ACCEPTED_VIOLATIONS.some((accepted) => accepts(accepted, problem)),
  )
  .map(
    ({ story, theme, locale, rule, element, detail }) =>
      `${story} | ${theme} ${locale} | ${rule} | ${element} | ${detail}`,
  )
  .sort();
const unused = ACCEPTED_VIOLATIONS.filter(
  (accepted) => !found.some((problem) => accepts(accepted, problem)),
).map(
  ({ rule, reason }) =>
    `accepted violation that no story has any more: ${rule} | ${reason}`,
);

console.log(
  `Checked ${views.length} views of stories: ${refused.length} problems, ${found.length - refused.length} accepted.`,
);
for (const line of [...refused, ...unused, ...theme]) {
  console.error(line);
}
if (views.length === 0) {
  console.error("The build has no stories.");
}
process.exitCode =
  views.length === 0 || [...refused, ...unused, ...theme].length > 0 ? 1 : 0;
