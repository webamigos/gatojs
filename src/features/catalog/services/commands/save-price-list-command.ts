"use server";

import { requireGroup } from "@/features/contacts/api";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { dayToDateColumn } from "@/shared/lib/timezone";
import type { OperationResult } from "@/shared/types/common";
import {
  savePriceListSchema,
  type PriceListValues,
} from "../../contracts/price.schemas";
import {
  refusal,
  type CatalogClient,
  type CatalogContext,
} from "../catalog-client";
import { changedPriceListFields } from "../price-list-changes";

function columnsOf({ groupIds: _groupIds, ...values }: PriceListValues) {
  return {
    ...values,
    validFrom: values.validFrom && dayToDateColumn(values.validFrom),
    validTo: values.validTo && dayToDateColumn(values.validTo),
  };
}

async function addGroups(
  tx: CatalogClient,
  context: CatalogContext,
  priceListId: string,
  groupIds: readonly string[],
): Promise<void> {
  for (const groupId of groupIds) {
    await requireGroup(tx, context, groupId);
  }
  await tx.priceListGroup.createMany({
    data: groupIds.map((groupId) => ({
      organizationId: context.organizationId,
      priceListId,
      groupId,
    })),
  });
}

const savePriceList = defineCommand({
  key: "catalog.save-price-list",
  module: "catalog",
  access: "module",
  permission: "catalog.edit-prices",
  input: savePriceListSchema,
  failureCode: "catalog.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["catalog.price-list-saved"],
  run: async (
    { id, version, ...values },
    context,
    emit,
  ): Promise<OperationResult<{ id: string }>> => {
    const { organizationId } = context;
    const { validFrom, validTo } = values;
    if (validFrom !== null && validTo !== null && validTo < validFrom) {
      return failure("catalog.invalid-period");
    }
    return prisma.$transaction(async (tx) => {
      if (id === undefined || version === undefined) {
        const added = await tx.priceList.create({
          data: { ...columnsOf(values), organizationId },
          select: { id: true },
        });
        await addGroups(tx, context, added.id, values.groupIds);
        await emit(
          "catalog.price-list-saved",
          {
            priceListId: added.id,
            change: "added",
            changedFields: [],
          },
          { tx },
        );
        return { success: true, data: added };
      }
      const active = { id, organizationId, archivedAt: null };
      const loaded = { ...active, ...unchangedSince(version) };
      const changedMeanwhile = () =>
        recordChangedOrNotFound(() => tx.priceList.count({ where: active }));
      const saved = await tx.priceList.findFirst({
        where: loaded,
        select: {
          name: true,
          currency: true,
          forEveryone: true,
          validFrom: true,
          validTo: true,
          groups: { where: { organizationId }, select: { groupId: true } },
        },
      });
      if (saved === null) {
        return changedMeanwhile();
      }
      const changedFields = changedPriceListFields(saved, values);
      if (changedFields.length === 0) {
        return { success: true, data: { id } };
      }
      const { count } = await tx.priceList.updateMany({
        where: loaded,
        data: columnsOf(values),
      });
      if (count === 0) {
        return changedMeanwhile();
      }
      if (changedFields.includes("currency")) {
        const prices = await tx.priceListItem.count({
          where: { organizationId, priceListId: id },
        });
        if (prices > 0) {
          throw refusal("catalog.currency-locked");
        }
      }
      if (changedFields.includes("groupIds")) {
        const savedIds = saved.groups.map(({ groupId }) => groupId);
        await tx.priceListGroup.deleteMany({
          where: {
            organizationId,
            priceListId: id,
            groupId: { notIn: values.groupIds },
          },
        });
        await addGroups(
          tx,
          context,
          id,
          values.groupIds.filter((groupId) => !savedIds.includes(groupId)),
        );
      }
      await emit(
        "catalog.price-list-saved",
        { priceListId: id, change: "changed", changedFields },
        { tx },
      );
      return { success: true, data: { id } };
    });
  },
});

export async function savePriceListCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(savePriceList, input, confirmation);
}
