import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { ConnectNotice } from "@/features/mcp/components/connect-notice";
import { GoToAppLink } from "@/features/mcp/components/go-to-app-link";

interface OAuthErrorPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({
  params,
}: OAuthErrorPageProps): Promise<Metadata> {
  if (!isModuleEnabled("mcp")) {
    return {};
  }
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "mcp" });
  return { title: t("consent-title") };
}

export default async function OAuthErrorPage() {
  if (!isModuleEnabled("mcp")) {
    notFound();
  }
  const t = await getTranslations("mcp");
  return (
    <ConnectNotice
      title={t("consent-title")}
      message={t("connect-not-started")}
      action={<GoToAppLink />}
    />
  );
}
