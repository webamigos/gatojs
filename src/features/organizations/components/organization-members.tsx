"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { BusyButton } from "@/shared/components/busy-button";
import { PageHeader } from "@/shared/components/page-header";
import type { AuthErrorLike } from "@/shared/lib/auth/error-messages";
import { useAuthErrorMessage } from "@/shared/hooks/use-auth-error-message";
import { authClient } from "@/shared/lib/auth/client";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { initials } from "@/shared/lib/initials";
import { useRoleLabel } from "./use-role-label";
import { defaultInviteRole } from "./role-label";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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
import type {
  OrganizationInvitationRow,
  OrganizationMemberRow,
} from "../contracts/organization-members.types";
import { resendInvitationCommand } from "../services/commands/resend-invitation-command";

interface OrganizationMembersProps {
  organizationName: string;
  currentUserId: string;
  currentRole: string;
  members: OrganizationMemberRow[];
  invitations: OrganizationInvitationRow[];
  inviteRoles: string[];
}

// WHY: custom role names come from the config at runtime; the better-auth client types
// only its built-in names, and the server-side guard decides every role.
type InvitationRole = Parameters<
  typeof authClient.organization.inviteMember
>[0]["role"];

export function OrganizationMembers({
  organizationName,
  currentUserId,
  members,
  invitations,
  inviteRoles,
}: OrganizationMembersProps) {
  const t = useTranslations("organizations");
  const tCommon = useTranslations("common");
  const authErrorMessage = useAuthErrorMessage();
  const router = useRouter();
  const labelOf = useRoleLabel();
  const { run, dialog } = useServiceModeAction();
  const canManage = inviteRoles.length > 0;

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState(() =>
    defaultInviteRole(inviteRoles),
  );
  const [inviting, setInviting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingInvitations = invitations.filter(
    (invitation) => invitation.status === "pending",
  );

  async function runMutation(
    id: string,
    mutation: () => Promise<{ error: AuthErrorLike | null }>,
    successMessage: string,
  ) {
    setBusyId(id);
    try {
      const result = await mutation();
      if (result.error) {
        toast.error(authErrorMessage(result.error, t("toast-generic-error")));
        return;
      }
      toast.success(successMessage);
      router.refresh();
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

  function onRemoveMember(member: OrganizationMemberRow) {
    if (!window.confirm(t("remove-confirm", { name: member.name }))) {
      return;
    }
    return runMutation(
      member.memberId,
      () =>
        authClient.organization.removeMember({
          memberIdOrEmail: member.memberId,
        }),
      t("toast-member-removed"),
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
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={organizationName} />

      <Card>
        <CardHeader>
          <CardTitle>{t("members-title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {members.map((member) => {
              const isSelf = member.userId === currentUserId;
              const isChangeable = member.assignableRoles.length > 0;
              const isRemovable =
                canManage && member.role !== ORG_ROLES.OWNER && !isSelf;
              return (
                <li
                  key={member.memberId}
                  className="flex items-center gap-3 py-3"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                    {initials(member.name) || "?"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {member.name}
                      {isSelf && (
                        <span className="text-muted-foreground">
                          {" "}
                          ({t("you")})
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {member.email}
                    </span>
                  </span>
                  {member.suspended && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger
                          render={<Badge variant="destructive" />}
                        >
                          {t("member-suspended")}
                        </TooltipTrigger>
                        <TooltipContent>
                          {t("member-suspended-hint")}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                  {isChangeable ? (
                    <Select
                      value={member.role}
                      onValueChange={(value) =>
                        value &&
                        value !== member.role &&
                        onChangeRole(member, value)
                      }
                    >
                      <SelectTrigger
                        className="w-36"
                        aria-label={t("role-of", { name: member.name })}
                        title={labelOf(member.role)}
                        disabled={busyId === member.memberId}
                      >
                        <span className="min-w-0 truncate">
                          {labelOf(member.role)}
                        </span>
                      </SelectTrigger>
                      <SelectContent>
                        {member.assignableRoles.map((role) => (
                          <SelectItem key={role} value={role}>
                            {labelOf(role)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span
                      className="max-w-36 truncate text-sm text-muted-foreground"
                      title={labelOf(member.role)}
                    >
                      {labelOf(member.role)}
                    </span>
                  )}
                  {isRemovable && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === member.memberId}
                      onClick={() => onRemoveMember(member)}
                    >
                      {t("remove")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle>{t("invite-title")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <form
              onSubmit={onInvite}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="min-w-48 flex-1 space-y-2">
                <Label htmlFor="invite-email">{t("invite-email")}</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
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
              <div>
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
                          variant="ghost"
                          size="sm"
                          aria-label={t("invitation-cancel-for", {
                            email: invitation.email,
                          })}
                          disabled={busyId === invitation.id}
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
      {dialog}
    </div>
  );
}
