import {
  decideModuleAccess,
  moduleByKey,
  type AccessContext,
} from "@/shared/lib/auth/permissions";
import type { SlotEntryData } from "@/shared/lib/devtools/kinds";
import { roleAllows, type RegisteredContribution } from "./slots";

export function anonymousViewer(multiOrg: boolean): AccessContext {
  return { userRole: "user", orgRole: null, multiOrg };
}

export function moduleVisibleTo(
  module: string,
  viewer: AccessContext,
): boolean {
  const moduleDef = moduleByKey(module);
  return moduleDef !== null && decideModuleAccess(moduleDef, viewer).allowed;
}

export function visibleContributions(
  contributions: readonly RegisteredContribution[],
  slotId: string,
  viewer: AccessContext,
): RegisteredContribution[] {
  return contributions.filter(
    (contribution) =>
      contribution.slot === slotId &&
      moduleVisibleTo(contribution.module, viewer) &&
      roleAllows(contribution, viewer),
  );
}

export type HiddenReason = "module-disabled" | "not-visible" | "roles";

export interface HiddenContribution {
  contribution: RegisteredContribution;
  reason: HiddenReason;
}

function hiddenReason(
  contribution: RegisteredContribution,
  viewer: AccessContext,
): HiddenReason | null {
  const moduleDef = moduleByKey(contribution.module);
  if (moduleDef === null) {
    return "module-disabled";
  }
  if (!decideModuleAccess(moduleDef, viewer).allowed) {
    return "not-visible";
  }
  return roleAllows(contribution, viewer) ? null : "roles";
}

export function hiddenContributions(
  contributions: readonly RegisteredContribution[],
  slotId: string,
  viewer: AccessContext,
): HiddenContribution[] {
  return contributions.flatMap((contribution) => {
    if (contribution.slot !== slotId) {
      return [];
    }
    const reason = hiddenReason(contribution, viewer);
    return reason === null ? [] : [{ contribution, reason }];
  });
}

export function slotEntryData(
  registry: readonly RegisteredContribution[],
  slotId: string,
  viewer: AccessContext,
  loadFailedIds: ReadonlySet<string> = new Set(),
): SlotEntryData {
  const hidden = new Map(
    hiddenContributions(registry, slotId, viewer).map((item) => [
      item.contribution,
      item.reason,
    ]),
  );
  return {
    slot: slotId,
    contributions: registry
      .filter((contribution) => contribution.slot === slotId)
      .map((contribution) => {
        const reason =
          hidden.get(contribution) ??
          (loadFailedIds.has(contribution.id) ? "load-failed" : null);
        return { id: contribution.id, rendered: reason === null, reason };
      }),
  };
}
