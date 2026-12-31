"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { InlineAlert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BusyButton } from "@/shared/components/busy-button";
import { STICKY_ACTIONS_COLUMN } from "@/shared/components/list/list-columns";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { PaginatedResult } from "@/shared/types/common";
import { FLAG_NOTE_MAX_LENGTH } from "../contracts/flag-change.schemas";
import type { FlagOrganization } from "../contracts/flag-pages.types";
import { setOrganizationValueCommand } from "../services/commands/set-organization-value-command";
import { ChangeError } from "./change-error";
import { useFlagChange } from "./use-flag-change";

const CHOICES = ["default", "on", "off"] as const;

interface FlagOrganizationsProps {
  flagKey: string;
  isOffForEverybody: boolean;
  list: PaginatedResult<FlagOrganization>;
  search: string | undefined;
}

function OrganizationRow({
  flagKey,
  organization,
}: {
  flagKey: string;
  organization: FlagOrganization;
}) {
  const t = useTranslations("feature-flags");
  const { save, isSaving, error, dialog } = useFlagChange();
  const [value, setValue] = useState(organization.value);
  const [note, setNote] = useState(organization.note ?? "");
  const isDefault = value === "default";

  async function submit() {
    const isSaved = await save(setOrganizationValueCommand, {
      key: flagKey,
      targetOrganizationId: organization.id,
      value,
      note: isDefault ? undefined : note,
    });
    if (isSaved && isDefault) {
      setNote("");
    }
  }

  return (
    <TableRow>
      <TableCell className="min-w-32 whitespace-normal">
        <span className="block font-medium wrap-anywhere">
          {organization.name}
        </span>
        <span className="block text-xs text-muted-foreground">
          {t("works-as", {
            value: t(organization.isOn ? "value-on" : "value-off"),
          })}
        </span>
        <ChangeError error={error} />
      </TableCell>
      <TableCell>
        <Select value={value} onValueChange={(next) => next && setValue(next)}>
          <SelectTrigger
            className="w-28 sm:w-36"
            aria-label={t("value-of", { name: organization.name })}
          >
            {t(`value-${value}`)}
          </SelectTrigger>
          <SelectContent>
            {CHOICES.map((choice) => (
              <SelectItem key={choice} value={choice}>
                {t(`value-${choice}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        <Input
          className="min-w-40"
          aria-label={t("note")}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={FLAG_NOTE_MAX_LENGTH}
          disabled={isDefault}
        />
      </TableCell>
      <TableCell className={STICKY_ACTIONS_COLUMN.cellClassName}>
        <BusyButton
          variant="outline"
          size="sm"
          busy={isSaving}
          onClick={submit}
        >
          {t("save")}
        </BusyButton>
        {dialog}
      </TableCell>
    </TableRow>
  );
}

export function FlagOrganizations({
  flagKey,
  isOffForEverybody,
  list,
  search,
}: FlagOrganizationsProps) {
  const t = useTranslations("feature-flags");
  const { update, isPending } = useListUrlParams(`/admin/flags/${flagKey}`);

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{t("organizations")}</h2>
      {isOffForEverybody && (
        <InlineAlert variant="warning" title={t("organizations-off")} />
      )}
      <SearchField label={t("search")} value={search} update={update} />
      <ListRegion isPending={isPending}>
        {list.items.length > 0 ? (
          <Card className="py-0">
            <Table aria-label={t("organizations")}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("column-organization")}</TableHead>
                  <TableHead>{t("column-value")}</TableHead>
                  <TableHead>{t("note")}</TableHead>
                  <TableHead className={STICKY_ACTIONS_COLUMN.className}>
                    <span className="sr-only">{t("save")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.items.map((organization) => (
                  <OrganizationRow
                    key={organization.id}
                    flagKey={flagKey}
                    organization={organization}
                  />
                ))}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <Card>
            <CardContent className="text-center text-sm text-muted-foreground">
              {t("no-organizations")}
            </CardContent>
          </Card>
        )}
        <ListPagination
          result={list}
          update={update}
          pageSizeOptions={[list.pageSize]}
        />
      </ListRegion>
    </section>
  );
}
