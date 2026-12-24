"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { authClient } from "@/shared/lib/auth/client";
import type { TwoFactorState } from "../contracts/two-factor.types";
import { twoFactorAccountErrorKey } from "../lib/two-factor-account-error";
import { TwoFactorBackupCodes } from "./two-factor-backup-codes";
import { TwoFactorPasswordForm } from "./two-factor-password-form";
import { TwoFactorSetup } from "./two-factor-setup";

type ToastKey = "two-factor-toast-on" | "two-factor-toast-off";

type Flow =
  | { step: "idle" }
  | { step: "setup"; totpUri: string; backupCodes: readonly string[] }
  | { step: "codes"; backupCodes: readonly string[]; savedToast?: ToastKey }
  | { step: "confirm-new-codes" }
  | { step: "confirm-disable" };

const IDLE: Flow = { step: "idle" };

interface TwoFactorSettingsProps {
  state: TwoFactorState;
  impersonating: boolean;
}

export function TwoFactorSettings({
  state,
  impersonating,
}: TwoFactorSettingsProps): ReactNode {
  const t = useTranslations("auth");
  const router = useRouter();
  const [flow, setFlow] = useState<Flow>(IDLE);
  const [refreshing, startRefresh] = useTransition();

  // WHY: one transition keeps the finished step on the page until the new state arrives, so the
  // old state does not flash in between.
  function finish(toastKey?: ToastKey) {
    if (toastKey) {
      toast.success(t(toastKey));
    }
    startRefresh(() => {
      setFlow(IDLE);
      router.refresh();
    });
  }

  async function enable(password: string): Promise<string | null> {
    const { data, error } = await authClient.twoFactor.enable({ password });
    if (error) {
      return twoFactorAccountErrorKey(error);
    }
    if (data.method !== "totp") {
      return twoFactorAccountErrorKey({});
    }
    setFlow({
      step: "setup",
      totpUri: data.totpURI,
      backupCodes: data.backupCodes,
    });
    return null;
  }

  async function confirmFirstCode(
    code: string,
    backupCodes: readonly string[],
  ): Promise<string | null> {
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    if (error) {
      return twoFactorAccountErrorKey(error);
    }
    setFlow({ step: "codes", backupCodes, savedToast: "two-factor-toast-on" });
    return null;
  }

  async function createNewCodes(password: string): Promise<string | null> {
    const { data, error } = await authClient.twoFactor.generateBackupCodes({
      password,
    });
    if (error) {
      return twoFactorAccountErrorKey(error);
    }
    setFlow({ step: "codes", backupCodes: data.backupCodes });
    return null;
  }

  async function disable(password: string): Promise<string | null> {
    const { error } = await authClient.twoFactor.disable({ password });
    if (error) {
      return twoFactorAccountErrorKey(error);
    }
    finish("two-factor-toast-off");
    return null;
  }

  function description(): string {
    switch (state.status) {
      case "needs-password":
        return t("two-factor-needs-password");
      case "off":
        return t("two-factor-description-off");
      case "on":
        return t("two-factor-description-on", {
          remaining: state.remainingBackupCodes,
        });
    }
  }

  if (impersonating) {
    return (
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>{description()}</p>
        <p>{t("two-factor-blocked")}</p>
      </div>
    );
  }

  if (flow.step === "setup") {
    const { totpUri, backupCodes } = flow;
    return (
      <TwoFactorSetup
        totpUri={totpUri}
        onSubmit={(code) => confirmFirstCode(code, backupCodes)}
      />
    );
  }

  if (flow.step === "codes") {
    const { backupCodes, savedToast } = flow;
    return (
      <TwoFactorBackupCodes
        codes={backupCodes}
        refreshing={refreshing}
        onSaved={() => finish(savedToast)}
      />
    );
  }

  if (state.status === "needs-password") {
    return (
      <Link href="/forgot-password" className="text-sm text-primary underline">
        {description()}
      </Link>
    );
  }

  if (state.status === "off") {
    return (
      <div className="space-y-4">
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{description()}</p>
          <p>{t("two-factor-other-methods")}</p>
        </div>
        <TwoFactorPasswordForm
          submitLabel={t("two-factor-enable")}
          refreshing={refreshing}
          onSubmit={enable}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{description()}</p>
      {flow.step === "idle" && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setFlow({ step: "confirm-new-codes" })}
          >
            {t("two-factor-new-codes")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setFlow({ step: "confirm-disable" })}
          >
            {t("two-factor-disable")}
          </Button>
        </div>
      )}
      {flow.step === "confirm-new-codes" && (
        <>
          <p className="text-sm">{t("two-factor-new-codes-hint")}</p>
          <TwoFactorPasswordForm
            submitLabel={t("two-factor-new-codes")}
            refreshing={refreshing}
            onSubmit={createNewCodes}
            onCancel={() => setFlow(IDLE)}
          />
        </>
      )}
      {flow.step === "confirm-disable" && (
        <>
          <p className="text-sm">{t("two-factor-disable-hint")}</p>
          <TwoFactorPasswordForm
            submitLabel={t("two-factor-disable")}
            refreshing={refreshing}
            onSubmit={disable}
            onCancel={() => setFlow(IDLE)}
          />
        </>
      )}
    </div>
  );
}
