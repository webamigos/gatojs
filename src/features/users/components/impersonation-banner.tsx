"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { UserCog } from "lucide-react";
import { useRouter } from "@/i18n/routing";
import { authClient } from "@/shared/lib/auth/client";
import { Button } from "@/components/ui/button";
import {
  ENDING_SOON_MINUTES,
  remainingMinutes,
} from "@/features/users/contracts/impersonation-countdown";

const TICK_INTERVAL_MS = 10_000;

interface ImpersonationBannerProps {
  active: boolean;
  userName: string;
  reason: string | null;
  expiresAt: string;
}

export function ImpersonationBanner({
  active,
  userName,
  reason,
  expiresAt,
}: ImpersonationBannerProps) {
  const t = useTranslations("users");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  if (!active) {
    return null;
  }

  const expiry = new Date(expiresAt);
  const minutes = Number.isNaN(expiry.getTime())
    ? null
    : remainingMinutes(expiry, now);

  async function handleStop() {
    setPending(true);
    try {
      const { error } = await authClient.admin.stopImpersonating();
      if (error) {
        toast.error(t("banner-stop-error"));
        return;
      }
      router.push("/users");
      router.refresh();
    } catch (error) {
      // eslint-disable-next-line no-console -- client components have no server logger
      console.error("Unexpected error while stopping impersonation:", error);
      toast.error(t("banner-stop-error"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      role="status"
      className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-warning/30 bg-[color-mix(in_oklch,var(--warning)_15%,transparent)] px-4 py-2 text-sm font-medium text-warning"
    >
      <UserCog className="h-4 w-4 shrink-0" />
      <span>{t("banner-active", { name: userName })}</span>
      {reason !== null && <span>{t("banner-reason", { reason })}</span>}
      {minutes !== null && <span>{t("banner-remaining", { minutes })}</span>}
      {minutes !== null && minutes < ENDING_SOON_MINUTES && (
        <span>{t("banner-ending-soon")}</span>
      )}
      <Button
        size="sm"
        variant="outline"
        className="h-7 border-warning/40"
        onClick={handleStop}
        disabled={pending}
      >
        {pending ? t("banner-stopping") : t("banner-stop")}
      </Button>
    </div>
  );
}
