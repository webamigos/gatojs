import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/routing";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { ConnectRefusalNotice } from "@/features/mcp/components/connect-refusal-notice";
import { ConsentForm } from "@/features/mcp/components/consent-form";
import { getConsentQuery } from "@/features/mcp/services/queries/connect-page-queries";
import {
  searchParamsQuery,
  type SearchParams,
} from "@/features/mcp/services/search-params-query";

interface ConsentPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({
  params,
}: ConsentPageProps): Promise<Metadata> {
  if (!isModuleEnabled("mcp")) {
    return {};
  }
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "mcp" });
  return { title: t("consent-title") };
}

export default async function OAuthConsentPage({
  params,
  searchParams,
}: ConsentPageProps) {
  if (!isModuleEnabled("mcp")) {
    notFound();
  }
  const oauthQuery = searchParamsQuery(await searchParams);
  const page = await getConsentQuery(oauthQuery);
  if (page.refusal === "signed-out") {
    const { locale } = await params;
    return redirect({ href: `/sign-in?${oauthQuery}`, locale });
  }
  if (page.refusal !== null) {
    return <ConnectRefusalNotice refusal={page.refusal} />;
  }
  return <ConsentForm {...page.data} />;
}
