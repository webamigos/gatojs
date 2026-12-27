import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";

export default async function PartnersPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireModuleAccess("partners");
  const t = await getTranslations("partners");

  return <h1 className="text-2xl font-semibold">{t("title")}</h1>;
}
