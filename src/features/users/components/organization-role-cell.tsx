"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import {
  rowControlProps,
  useFocusAfterBusy,
  useRowMayLeave,
} from "@/shared/hooks/use-row-focus";
import { useRoleLabel } from "@/features/organizations/components/use-role-label";
import { setOrganizationRoleCommand } from "../services/commands/set-organization-role-command";
import { ORG_ROLES, storedRoleIncludesOwner } from "@/shared/lib/auth/roles";

interface OrganizationRoleCellProps {
  userId: string;
  userName: string;
  organizationRole: string | null;
  roles: readonly string[];
  disabled?: boolean;
}

export function OrganizationRoleCell({
  userId,
  userName,
  organizationRole,
  roles,
  disabled = false,
}: OrganizationRoleCellProps) {
  const t = useTranslations("users");
  const router = useRouter();
  const labelOf = useRoleLabel();
  const serviceModeAction = useServiceModeAction();
  const [pending, setPending] = useState(false);
  const rowMayLeave = useRowMayLeave();
  const triggerRef = useFocusAfterBusy(pending);

  if (organizationRole === null) {
    return (
      <span className="text-sm text-muted-foreground">
        {t("organization-role-none")}
      </span>
    );
  }

  if (storedRoleIncludesOwner(organizationRole)) {
    return (
      <span
        className="block max-w-40 truncate text-sm"
        title={labelOf(ORG_ROLES.OWNER)}
      >
        {labelOf(ORG_ROLES.OWNER)}
      </span>
    );
  }

  const currentRole = organizationRole;

  if (roles.length === 0) {
    return (
      <span
        className="block max-w-40 truncate text-sm"
        title={labelOf(currentRole)}
      >
        {labelOf(currentRole)}
      </span>
    );
  }

  async function changeRole(role: string) {
    setPending(true);
    try {
      const result = await serviceModeAction.run(setOrganizationRoleCommand, {
        userId,
        role,
      });
      if (result === null) {
        return;
      }
      if (!result.success) {
        toast.error(result.error ?? t("errors.set-organization-role-failed"));
        return;
      }
      toast.success(t("toast-organization-role-changed"));
      rowMayLeave(userId, "role");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Select
        value={currentRole}
        onValueChange={(value) =>
          value && value !== currentRole && changeRole(value)
        }
      >
        <SelectTrigger
          ref={triggerRef}
          {...rowControlProps("role", userId)}
          className="w-40 scroll-mr-28"
          aria-label={t("organization-role-of", { name: userName })}
          title={labelOf(currentRole)}
          disabled={disabled || pending}
        >
          <span className="min-w-0 truncate">{labelOf(currentRole)}</span>
        </SelectTrigger>
        <SelectContent>
          {roles.map((role) => (
            <SelectItem key={role} value={role}>
              {labelOf(role)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {serviceModeAction.dialog}
    </>
  );
}
