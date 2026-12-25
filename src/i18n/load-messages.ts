import * as serverRegistry from "@/server-registry.generated";
import type { Locale } from "./config";
import { mergeMessages } from "./merge-messages";
import {
  applyMessageOverrides,
  MessageOverrideError,
  messageOverrideProblems,
} from "./message-overrides";
import type { MessageLocale } from "./messages.generated";
import { projectLocales } from "./project-locales";

const OVERRIDES_FILE = "src/gato.messages.ts";

type Messages = Record<string, unknown>;

type OverridesLoader = () => Promise<{ default: unknown }>;

function projectOverridesLoader(): OverridesLoader | null {
  return serverRegistry.projectMessageOverrides;
}

type CheckedOverrides = Partial<Record<string, Messages>>;

let checkedOverrides: Promise<CheckedOverrides> | undefined;

async function loadBaseMessages(locale: MessageLocale): Promise<Messages> {
  const { coreMessages, moduleMessages } = serverRegistry;
  const [core, modules] = await Promise.all([
    coreMessages[locale](),
    Promise.all(
      moduleMessages[locale].map(async ({ key, load }) => ({
        key,
        messages: await load(),
      })),
    ),
  ]);
  return mergeMessages(core, modules);
}

function overriddenLocales(overrides: unknown): MessageLocale[] {
  const registryLocales = Object.keys(
    serverRegistry.coreMessages,
  ) as MessageLocale[];
  return registryLocales.filter((locale) =>
    Object.hasOwn(Object(overrides), locale),
  );
}

async function loadCheckedOverrides(): Promise<CheckedOverrides> {
  const loadOverrides = projectOverridesLoader();
  if (loadOverrides === null) {
    return {};
  }
  const overrides: unknown = (await loadOverrides()).default;
  const entries = await Promise.all(
    overriddenLocales(overrides).map(
      async (locale) => [locale, await loadBaseMessages(locale)] as const,
    ),
  );
  const problems = messageOverrideProblems({
    base: Object.fromEntries(entries),
    overrides,
    knownNamespaces: serverRegistry.messageNamespaces,
    locales: projectLocales,
  });
  if (problems.length > 0) {
    throw new MessageOverrideError(
      `Invalid message overrides in ${OVERRIDES_FILE}:\n${problems.join("\n")}`,
    );
  }
  return overrides as CheckedOverrides;
}

function sharedCheckedOverrides(): Promise<CheckedOverrides> {
  if (checkedOverrides !== undefined) {
    return checkedOverrides;
  }
  // WHY: only the dev server sees edits to src/gato.messages.ts; a built app keeps
  // the first valid overrides, whatever TARGET_ENV it runs in.
  const keepForProcess = process.env.NODE_ENV !== "development";
  const pending = loadCheckedOverrides();
  checkedOverrides = pending;
  const forget = () => {
    if (checkedOverrides === pending) {
      checkedOverrides = undefined;
    }
  };
  pending.then(keepForProcess ? undefined : forget, forget);
  return pending;
}

export async function loadMessages(locale: Locale): Promise<Messages> {
  const [base, overrides] = await Promise.all([
    loadBaseMessages(locale),
    sharedCheckedOverrides(),
  ]);
  return applyMessageOverrides(base, overrides[locale]);
}
