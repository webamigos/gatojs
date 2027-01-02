import { useTranslations } from "next-intl";
import { BackLink } from "./back-link";

export function BackToForms() {
  const t = useTranslations("inquiries");
  return <BackLink href="/inquiries/forms" label={t("forms-title")} />;
}
