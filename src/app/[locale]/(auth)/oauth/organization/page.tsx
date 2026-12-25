import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/routing";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { ConnectRefusalNotice } from "@/features/mcp/components/connect-refusal-notice";
import { OrganizationPicker } from "@/features/mcp/components/organization-picker";
import { getOrganizationPickerQuery } from "@/features/mcp/services/queries/connect-page-queries";
import {
  searchParamsQuery,
  type SearchParams,
} from "@/features/mcp/services/search-params-query";

// WHY: the page title depends on the same answer as the page, so both share one read.
const pickerOfTheRequest = cache(getOrganizationPickerQuery);

interface OrganizationPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({
  params,
  searchParams,
}: OrganizationPageProps): Promise<Metadata> {
  if (!isModuleEnabled("mcp")) {
    return {};
  }
  const { locale } = await params;
  const { refusal } = await pickerOfTheRequest(
    searchParamsQuery(await searchParams),
    locale,
  );
  const t = await getTranslations({ locale, namespace: "mcp" });
  return { title: t(refusal === null ? "picker-title" : "consent-title") };
}

export default async function OAuthOrganizationPage({
  params,
  searchParams,
}: OrganizationPageProps) {
  if (!isModuleEnabled("mcp")) {
    notFound();
  }
  const { locale } = await params;
  const oauthQuery = searchParamsQuery(await searchParams);
  const page = await pickerOfTheRequest(oauthQuery, locale);
  if (page.refusal === "signed-out") {
    return redirect({ href: `/sign-in?${oauthQuery}`, locale });
  }
  if (page.refusal !== null) {
    return <ConnectRefusalNotice refusal={page.refusal} />;
  }
  return <OrganizationPicker {...page.data} oauthQuery={oauthQuery} />;
}
