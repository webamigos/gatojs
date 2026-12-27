import { getTranslations } from "next-intl/server";

export default async function PartnerSignUpNote() {
  const t = await getTranslations("partners");
  return <p className="text-muted-foreground text-sm">{t("sign-up-note")}</p>;
}
