"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { acceptInvitationCommand } from "../services/commands/accept-invitation-command";

interface AcceptInvitationButtonProps {
  invitationId: string;
}

export function AcceptInvitationButton({
  invitationId,
}: AcceptInvitationButtonProps) {
  const t = useTranslations("organizations");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onAccept() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await acceptInvitationCommand({ invitationId });
        if (!result.success) {
          setError(result.error ?? t("accept-failed"));
          return;
        }
        router.push("/dashboard");
      } catch {
        setError(t("accept-failed"));
      }
    });
  }

  return (
    <div className="space-y-2">
      <Button type="button" onClick={onAccept} disabled={isPending}>
        {isPending ? t("accept-submitting") : t("accept-submit")}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
