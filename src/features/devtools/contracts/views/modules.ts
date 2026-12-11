import type {
  DevtoolsSnapshot,
  ModuleSnapshot,
  SnapshotHint,
} from "../snapshot.types";
import type { Translate } from "./translate";

export type Badge = { label: string; tone: "neutral" | "warning" };

export type ModuleRow = { title: string; subtitle: string; badges: Badge[] };

export type EnvRow = { name: string; status: string };

export type HintRow = { severity: "warning"; text: string };

export function moduleRow(module: ModuleSnapshot, t: Translate): ModuleRow {
  const version =
    module.version === null
      ? t("projectModule")
      : t("version", { version: module.version });
  const state = t(module.enabled ? "state.enabled" : "state.disabled");
  const badges: Badge[] = [];
  if (!module.compatible && module.requiresCore !== null) {
    badges.push({
      label: t("needsCore", { range: module.requiresCore }),
      tone: "warning",
    });
  }
  return {
    title: module.key,
    subtitle: t("subtitle", { version, state }),
    badges,
  };
}

export function envRows(env: ModuleSnapshot["env"], t: Translate): EnvRow[] {
  return env.map(({ name, present }) => ({
    name,
    status: t(present ? "env.set" : "env.notSet"),
  }));
}

export function snapshotHeader(
  snapshot: DevtoolsSnapshot,
  t: Translate,
): string {
  return t("header", {
    version: snapshot.core.version,
    format: snapshot.core.gatoFormat,
    targetEnv: snapshot.target.targetEnv,
    nodeEnv: snapshot.target.nodeEnv,
  });
}

export function providerBadges(
  providers: DevtoolsSnapshot["providers"],
  t: Translate,
): Badge[] {
  return [
    { label: t("providers.mail", { value: providers.mail }), tone: "neutral" },
    {
      label: t("providers.storage", { value: providers.storage }),
      tone: "neutral",
    },
    {
      label: t(
        providers.redis
          ? "providers.redisConfigured"
          : "providers.redisNotConfigured",
      ),
      tone: "neutral",
    },
  ];
}

export function hintRow(hint: SnapshotHint, t: Translate): HintRow {
  switch (hint.kind) {
    case "same-priority-contribution":
      return {
        severity: "warning",
        text: t("hints.samePriority", {
          slot: hint.slot,
          priority: hint.priority,
          ids: hint.ids.join(", "),
        }),
      };
    case "core-too-old":
      return {
        severity: "warning",
        text: t("hints.coreTooOld", {
          module: hint.module,
          requiresCore: hint.requiresCore,
          core: hint.core,
        }),
      };
  }
}
