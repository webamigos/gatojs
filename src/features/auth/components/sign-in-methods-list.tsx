"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { authClient } from "@/shared/lib/auth/client";

const PASSWORD_PROVIDER_ID = "credential";
const PROVIDER_CANCELLED_ERROR = "access_denied";
const ACCOUNT_PATH = "/account";

interface Method {
  providerId: string;
  accountId: string;
  label: string;
}

interface SignInMethodsListProps {
  methods: readonly Method[];
  available: readonly { id: string; label: string }[];
  canConnect: boolean;
  impersonating: boolean;
  passwordEnabled?: boolean;
  magicLinkEnabled?: boolean;
  secondFactorOn?: boolean;
}

export function SignInMethodsList({
  methods,
  available,
  canConnect,
  impersonating,
  passwordEnabled = true,
  magicLinkEnabled = false,
  secondFactorOn = false,
}: SignInMethodsListProps): ReactNode {
  const t = useTranslations("auth");
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const connectError = useSearchParams().get("error");
  const connectErrorShown = useRef(false);

  useEffect(() => {
    if (connectErrorShown.current) {
      return;
    }
    connectErrorShown.current = true;
    if (connectError && connectError !== PROVIDER_CANCELLED_ERROR) {
      toast.error(t("error-connect"));
    }
  }, [connectError, t]);

  const isOnlyMethod = methods.length === 1;
  const visibleMethods = methods.filter(
    (method) => passwordEnabled || method.providerId !== PASSWORD_PROVIDER_ID,
  );
  const showHint =
    isOnlyMethod &&
    !magicLinkEnabled &&
    methods[0]?.providerId !== PASSWORD_PROVIDER_ID &&
    !impersonating;

  async function connect(provider: string) {
    setPending(provider);
    const result = await authClient.linkSocial({
      provider,
      callbackURL: ACCOUNT_PATH,
      errorCallbackURL: ACCOUNT_PATH,
    });
    setPending(null);
    if (result.error) {
      toast.error(t("error-connect"));
    }
  }

  async function disconnect(accountId: string) {
    setPending(accountId);
    const result = await authClient.unlinkAccount({ accountId });
    setPending(null);
    if (result.error) {
      toast.error(t("error-disconnect"));
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-md border">
        {visibleMethods.map((method) => {
          const removable =
            method.providerId !== PASSWORD_PROVIDER_ID &&
            !isOnlyMethod &&
            !impersonating;
          return (
            <li
              key={method.accountId}
              className="flex items-center justify-between gap-3 p-3"
            >
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {method.providerId === PASSWORD_PROVIDER_ID
                    ? t("password-method")
                    : method.label}
                </p>
                {secondFactorOn &&
                method.providerId !== PASSWORD_PROVIDER_ID ? (
                  <p className="text-xs text-muted-foreground">
                    {t("two-factor-method-refused")}
                  </p>
                ) : null}
              </div>
              {removable ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending !== null}
                  onClick={() => disconnect(method.accountId)}
                >
                  {t("disconnect")}
                </Button>
              ) : null}
            </li>
          );
        })}
        {magicLinkEnabled ? (
          <li className="space-y-1 p-3">
            <p className="text-sm font-medium">{t("magic-link-method")}</p>
            <p className="text-xs text-muted-foreground">
              {t(
                secondFactorOn
                  ? "two-factor-method-refused"
                  : "magic-link-method-hint",
              )}
            </p>
          </li>
        ) : null}
        {available.map((provider) => (
          <li
            key={provider.id}
            className="flex items-center justify-between gap-3 p-3"
          >
            <span className="text-sm font-medium">{provider.label}</span>
            {canConnect && !impersonating ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending !== null}
                onClick={() => connect(provider.id)}
              >
                {t("connect")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {showHint ? (
        <p className="text-xs text-muted-foreground">{t("last-method-hint")}</p>
      ) : null}
    </div>
  );
}
