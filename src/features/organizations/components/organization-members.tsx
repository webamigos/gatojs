"use client";

import {
  startTransition,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { BusyButton } from "@/shared/components/busy-button";
import { PageHeader } from "@/shared/components/page-header";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import type { AuthErrorLike } from "@/shared/lib/auth/error-messages";
import { useAuthErrorMessage } from "@/shared/hooks/use-auth-error-message";
import {
  rowControlProps,
  useRowFocus,
  type RowControl,
} from "@/shared/hooks/use-row-focus";
import { authClient } from "@/shared/lib/auth/client";
import { useRoleLabel } from "./use-role-label";
import { defaultInviteRole } from "./role-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import type { PaginatedResult } from "@/shared/types/common";
import type { MemberListFilters } from "../contracts/member-list.schemas";
import type {
  OrganizationInvitationRow,
  OrganizationMemberListItem,
  OrganizationMemberRow,
} from "../contracts/organization-members.types";
import { resendInvitationCommand } from "../services/commands/resend-invitation-command";
import { OrganizationMembersTable } from "./organization-members-table";

interface OrganizationMembersProps {
  organizationName: string;
  currentUserId: string;
  currentRole: string;
  result: PaginatedResult<OrganizationMemberListItem>;
  filters: MemberListFilters;
  invitations: OrganizationInvitationRow[];
  inviteRoles: string[];
  actions?: ReactNode;
}

// WHY: custom role names come from the config at runtime; the better-auth client types
// only its built-in names, and the server-side guard decides every role.
type InvitationRole = Parameters<
  typeof authClient.organization.inviteMember
>[0]["role"];

// WHY: the focus moves to the next Cancel button while Enter is still down, and a browser
// clicks the focused button on every repeated keydown.
function ignoreHeldEnter(event: KeyboardEvent) {
  if (event.repeat && event.key === "Enter") {
    event.preventDefault();
  }
}

export function OrganizationMembers({
  organizationName,
  currentUserId,
  result,
  filters,
  invitations,
  inviteRoles,
  actions,
}: OrganizationMembersProps) {
  const t = useTranslations("organizations");
  const tCommon = useTranslations("common");
  const authErrorMessage = useAuthErrorMessage();
  const router = useRouter();
  const labelOf = useRoleLabel();
  const { run, dialog } = useServiceModeAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const canManage = inviteRoles.length > 0;

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState(() =>
    defaultInviteRole(inviteRoles),
  );
  const [inviting, setInviting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyControl, setBusyControl] = useState<RowControl | null>(null);
  const [removedIds, addRemovedId] = useOptimistic<string[], string>(
    [],
    (ids, id) => [...ids, id],
  );
  const memberIds = useMemo(
    () => result.items.map((member) => member.memberId),
    [result.items],
  );
  const { regionRef, rowMayLeave } = useRowFocus(memberIds);

  const pendingInvitations = useMemo(
    () => invitations.filter((invitation) => invitation.status === "pending"),
    [invitations],
  );
  const pendingInvitationIds = useMemo(
    () => pendingInvitations.map((invitation) => invitation.id),
    [pendingInvitations],
  );
  const inviteTitleRef = useRef<HTMLHeadingElement>(null);
  const { regionRef: invitationsRef, rowMayLeave: invitationMayLeave } =
    useRowFocus(pendingInvitationIds, inviteTitleRef);

  async function runMutation(
    id: string,
    mutation: () => Promise<{ error: AuthErrorLike | null }>,
    successMessage: string,
    rowControl: RowControl,
  ) {
    setBusyId(id);
    setBusyControl(rowControl);
    try {
      const result = await mutation();
      if (result.error) {
        toast.error(authErrorMessage(result.error, t("toast-generic-error")));
        return;
      }
      toast.success(successMessage);
      if (rowControl === "cancel-invitation") {
        invitationMayLeave(id, rowControl);
      } else {
        rowMayLeave(id, rowControl);
      }
      startTransition(() => {
        if (rowControl === "remove") {
          addRemovedId(id);
        }
        router.refresh();
      });
    } catch {
      toast.error(t("toast-generic-error"));
    } finally {
      setBusyId(null);
    }
  }

  async function onInvite(event: React.FormEvent) {
    event.preventDefault();
    const email = inviteEmail.trim();
    setInviting(true);
    try {
      const result = await authClient.organization.inviteMember({
        email,
        role: inviteRole as InvitationRole,
      });
      if (result.error) {
        toast.error(authErrorMessage(result.error, t("toast-invite-error")));
        return;
      }
      toast.success(t("toast-invited", { email }));
      setInviteEmail("");
      router.refresh();
    } catch {
      toast.error(t("toast-invite-error"));
    } finally {
      setInviting(false);
    }
  }

  function onCancelInvitation(invitationId: string) {
    return runMutation(
      invitationId,
      () => authClient.organization.cancelInvitation({ invitationId }),
      t("toast-invitation-cancelled"),
      "cancel-invitation",
    );
  }

  async function onResendInvitation({ id, email }: OrganizationInvitationRow) {
    setBusyId(id);
    try {
      const result = await run(resendInvitationCommand, { invitationId: id });
      if (result === null) {
        return;
      }
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      if (result.warning === "mail-failed") {
        toast.warning(t("toast-invitation-resend-mail-failed", { email }));
      } else {
        toast.success(t("toast-invitation-resent", { email }));
      }
      router.refresh();
    } catch {
      toast.error(t("toast-generic-error"));
    } finally {
      setBusyId(null);
    }
  }

  async function onRemoveMember(member: OrganizationMemberRow) {
    const confirmed = await confirm({
      title: t("remove-confirm", { name: member.name }),
      action: t("remove"),
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    return runMutation(
      member.memberId,
      () =>
        authClient.organization.removeMember({
          memberIdOrEmail: member.memberId,
        }),
      t("toast-member-removed"),
      "remove",
    );
  }

  function onChangeRole(member: OrganizationMemberRow, role: string) {
    return runMutation(
      member.memberId,
      () =>
        authClient.organization.updateMemberRole({
          memberId: member.memberId,
          role,
        }),
      t("toast-role-changed"),
      "role",
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={organizationName} />

      {canManage && (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle>
              <h2
                ref={inviteTitleRef}
                tabIndex={-1}
                className="w-fit rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {t("invite-title")}
              </h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <form
              onSubmit={onInvite}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                <Label htmlFor="invite-email">{t("invite-email")}</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="invite-role">{t("invite-role")}</Label>
                <Select
                  value={inviteRole}
                  onValueChange={(value) => value && setInviteRole(value)}
                >
                  <SelectTrigger
                    id="invite-role"
                    className="w-36"
                    title={labelOf(inviteRole)}
                  >
                    <span className="min-w-0 truncate">
                      {labelOf(inviteRole)}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {inviteRoles.map((role) => (
                      <SelectItem key={role} value={role}>
                        {labelOf(role)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="submit" disabled={inviting || !inviteEmail.trim()}>
                {inviting ? t("inviting") : t("invite-submit")}
              </Button>
            </form>

            {pendingInvitations.length > 0 && (
              <div ref={invitationsRef}>
                <p className="mb-2 text-sm font-medium">
                  {t("pending-invitations")}
                </p>
                <ul className="divide-y">
                  {pendingInvitations.map((invitation) => (
                    <li
                      key={invitation.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                    >
                      <span className="min-w-40 flex-1">
                        <span
                          className="block truncate text-sm"
                          title={invitation.email}
                        >
                          {invitation.email}
                        </span>
                        <span className="flex items-center gap-2">
                          <span
                            className="block truncate text-xs text-muted-foreground"
                            title={labelOf(invitation.role)}
                          >
                            {labelOf(invitation.role)}
                          </span>
                          {invitation.expired && (
                            <Badge variant="outline" size="sm">
                              {t("invitation-expired")}
                            </Badge>
                          )}
                        </span>
                      </span>
                      <span className="ml-auto flex flex-wrap justify-end gap-1">
                        <BusyButton
                          variant="outline"
                          size="sm"
                          aria-label={t("invitation-resend-for", {
                            email: invitation.email,
                          })}
                          disabled={busyId === invitation.id}
                          onClick={() => onResendInvitation(invitation)}
                        >
                          {t("invitation-resend")}
                        </BusyButton>
                        <BusyButton
                          {...rowControlProps(
                            "cancel-invitation",
                            invitation.id,
                          )}
                          variant="ghost"
                          size="sm"
                          aria-label={t("invitation-cancel-for", {
                            email: invitation.email,
                          })}
                          disabled={busyId === invitation.id}
                          onKeyDown={ignoreHeldEnter}
                          onClick={() => onCancelInvitation(invitation.id)}
                        >
                          {tCommon("cancel")}
                        </BusyButton>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <OrganizationMembersTable
        result={result}
        filters={filters}
        actions={actions}
        currentUserId={currentUserId}
        canManage={canManage}
        busyId={busyId}
        busyControl={busyControl}
        removedIds={removedIds}
        regionRef={regionRef}
        onChangeRole={onChangeRole}
        onRemove={onRemoveMember}
      />
      {confirmDialog}
      {dialog}
    </div>
  );
}
