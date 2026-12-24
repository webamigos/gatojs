"use client";

import { createContext, useContext } from "react";
import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PersonNameCell } from "@/shared/components/list/person-cells";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import {
  type RowControl,
  rowControlProps,
  useFocusAfterBusy,
} from "@/shared/hooks/use-row-focus";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { initials } from "@/shared/lib/initials";
import { formatDateTime } from "@/shared/lib/timezone";
import type { OrganizationMemberListItem } from "../contracts/organization-members.types";
import { useRoleLabel } from "./use-role-label";

export interface MemberRowActions {
  currentUserId: string;
  canManage: boolean;
  busyId: string | null;
  busyControl: RowControl | null;
  removedIds: readonly string[];
  onChangeRole: (member: OrganizationMemberListItem, role: string) => void;
  onRemove: (member: OrganizationMemberListItem) => void;
}

interface MemberCellProps {
  member: OrganizationMemberListItem;
}

export const MemberRowActionsContext = createContext<MemberRowActions | null>(
  null,
);

function useMemberRowActions(): MemberRowActions {
  const actions = useContext(MemberRowActionsContext);
  if (!actions) {
    throw new Error("A member cell needs MemberRowActionsContext");
  }
  return actions;
}

function MemberSuspendedBadge() {
  const t = useTranslations("organizations");
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Badge variant="destructive" />}>
          {t("member-suspended")}
        </TooltipTrigger>
        <TooltipContent>{t("member-suspended-hint")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function MemberNameCell({ member }: MemberCellProps) {
  const t = useTranslations("organizations");
  const { currentUserId } = useMemberRowActions();
  return (
    <PersonNameCell
      name={member.name}
      email={member.email}
      textClassName="max-w-none sm:max-w-none lg:max-w-52 xl:max-w-56"
      avatar={
        <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground lg:flex">
          {initials(member.name) || "?"}
        </span>
      }
      note={
        member.userId === currentUserId && (
          <span className="shrink-0 whitespace-pre text-muted-foreground">
            {" "}
            ({t("you")})
          </span>
        )
      }
      badge={
        member.suspended && (
          <span className="mt-1 block lg:hidden">
            <MemberSuspendedBadge />
          </span>
        )
      }
    />
  );
}

export function MemberRoleCell({ member }: MemberCellProps) {
  const t = useTranslations("organizations");
  const labelOf = useRoleLabel();
  const { busyId, busyControl, onChangeRole } = useMemberRowActions();
  const currentLabel = labelOf(member.role);
  const isBusy = busyId === member.memberId;
  const triggerRef = useFocusAfterBusy(isBusy && busyControl === "role");

  if (member.assignableRoles.length === 0) {
    return (
      <span
        className="block max-w-36 truncate text-sm text-muted-foreground max-lg:max-w-34"
        title={currentLabel}
      >
        {currentLabel}
      </span>
    );
  }

  return (
    <Select
      value={member.role}
      onValueChange={(value) =>
        value && value !== member.role && onChangeRole(member, value)
      }
    >
      <SelectTrigger
        ref={triggerRef}
        {...rowControlProps("role", member.memberId)}
        className="w-36 scroll-mr-28 max-lg:w-34"
        aria-label={t("role-of", { name: member.name })}
        title={currentLabel}
        disabled={isBusy}
      >
        <span className="min-w-0 truncate">{currentLabel}</span>
      </SelectTrigger>
      <SelectContent>
        {member.assignableRoles.map((role) => (
          <SelectItem key={role} value={role}>
            {labelOf(role)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function MemberStatusCell({ member }: MemberCellProps) {
  const t = useTranslations("organizations");

  if (!member.suspended) {
    return <Badge variant="success">{t("member-status-active")}</Badge>;
  }

  return <MemberSuspendedBadge />;
}

export function MemberJoinedCell({ member }: MemberCellProps) {
  const locale = useLocale();
  const timeZone = useTimezone();
  return (
    <span className="text-sm text-muted-foreground">
      {formatDateTime(new Date(member.joinedAt), {
        timeZone,
        locale,
        style: "date",
      })}
    </span>
  );
}

export function MemberActionsCell({ member }: MemberCellProps) {
  const t = useTranslations("organizations");
  const {
    currentUserId,
    canManage,
    busyId,
    busyControl,
    removedIds,
    onRemove,
  } = useMemberRowActions();
  const isBusy = busyId === member.memberId;
  const isRemoved = removedIds.includes(member.memberId);
  const buttonRef = useFocusAfterBusy(
    isRemoved || (isBusy && busyControl === "remove"),
  );
  const isRemovable =
    canManage &&
    member.role !== ORG_ROLES.OWNER &&
    member.userId !== currentUserId;

  if (!isRemovable) {
    return null;
  }

  return (
    <div className="flex justify-end">
      <Button
        ref={buttonRef}
        {...rowControlProps("remove", member.memberId)}
        variant="outline"
        size="sm"
        className="max-lg:size-8 max-lg:px-0"
        aria-label={t("remove-member", { name: member.name })}
        disabled={isBusy || isRemoved}
        onClick={() => onRemove(member)}
      >
        <Trash2 className="size-4 lg:hidden" aria-hidden="true" />
        <span className="max-lg:hidden">{t("remove")}</span>
      </Button>
    </div>
  );
}
