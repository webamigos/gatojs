import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commandPrefix } from "../../cli.js";
import {
  ICON_NAME,
  iconSuggestion,
  readLucideNames,
} from "../../generate/nav-icons.js";
import { GATO_STATE_PATH, renderState } from "../../manifest/state.js";
import { displayName, newFeatureNameProblem } from "../names.js";
import { addProjectModule } from "../state-edit.js";
import { addCatalogEntries } from "../templates/extension-points.js";
import { addMessages } from "../templates/i18n.js";
import { moduleTemplate } from "../templates/module.js";
import { pageComponentName, pageTemplate } from "../templates/page.js";
import type { PlannedCreate, ScaffoldKind, TranslateEntry } from "../types.js";

const DEFAULT_ICON = "box";
const SOURCE_LOCALE = "en";

async function iconProblem(
  icon: string,
  projectDir: string,
): Promise<string | null> {
  if (!ICON_NAME.test(icon)) {
    return `Icon "${icon}": use a lucide icon name such as box or notebook-pen`;
  }
  const known = await readLucideNames(projectDir);
  return known === null || known.has(icon)
    ? null
    : `Icon "${icon}": unknown lucide icon.${iconSuggestion(icon, known)}`;
}

function featureMessages(
  feature: string,
  withPage: boolean,
): Record<string, string> {
  const name = displayName(feature);
  const texts = { title: name, empty: `No ${name.toLowerCase()} yet` };
  return withPage ? { nav: name, ...texts } : texts;
}

export const featureKind: ScaffoldKind = {
  name: "feature",
  usage: "feature <name> [--icon <lucide-name>] [--no-page]",
  positionals: ["feature"],
  options: {
    icon: { type: "string", default: DEFAULT_ICON },
    "no-page": { type: "boolean", default: false },
  },
  async plan({ facts, positionals, values, distribution }) {
    const [feature] = positionals;
    const icon = String(values.icon);
    const problems = [
      await newFeatureNameProblem(feature, facts),
      await iconProblem(icon, facts.projectDir),
    ].filter((problem) => problem !== null);
    if (problems.length > 0) {
      return { refused: problems };
    }
    const withPage = values["no-page"] !== true;
    const featureDir = `src/features/${feature}`;
    const pageDir = `src/app/[locale]/(app)/${feature}`;
    const messages = featureMessages(feature, withPage);
    const localeFiles = facts.state.locales.map((locale) => ({
      locale,
      path: `${featureDir}/i18n/${locale}.json`,
    }));
    const creates: PlannedCreate[] = [
      {
        path: `${featureDir}/module.ts`,
        content: moduleTemplate({ feature, icon, withPage }),
      },
      ...localeFiles.map(({ path }) => ({
        path,
        content: addMessages(null, path, messages).next,
      })),
      {
        path: `${featureDir}/extension-points.json`,
        content: addCatalogEntries(null, {
          feature,
          nav: withPage
            ? {
                [`${feature}.home`]: `${displayName(feature)} link in the sidebar`,
              }
            : undefined,
        }),
      },
    ];
    if (withPage) {
      creates.push({
        path: `${pageDir}/page.tsx`,
        content: pageTemplate({
          feature,
          segments: [feature],
          titleKey: "title",
          query: null,
        }),
      });
    }
    const toTranslate: TranslateEntry[] = localeFiles
      .filter(({ locale }) => locale !== SOURCE_LOCALE)
      .map(({ path }) => ({ path, keys: Object.keys(messages) }));
    const files = withPage
      ? [`${featureDir}/**`, `${pageDir}/**`]
      : [`${featureDir}/**`];
    const previousState = await readFile(
      join(facts.projectDir, GATO_STATE_PATH),
      "utf8",
    );
    const nextState = renderState(
      addProjectModule(facts.state, {
        name: feature,
        description: displayName(feature),
        files,
      }),
    );
    return {
      creates,
      edits: [
        { path: GATO_STATE_PATH, previous: previousState, next: nextState },
      ],
      problems: [],
      skipped: [],
      toTranslate,
      nextSteps: [
        `${commandPrefix(distribution)} new model ${feature} <Name>`,
        "npm run verify",
      ],
      tests: withPage
        ? [
            {
              kind: "page",
              path: `${pageDir}/__tests__/page.test.tsx`,
              subjects: [pageComponentName([feature])],
            },
          ]
        : [],
      generate: true,
    };
  },
};
