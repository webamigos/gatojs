import { useTranslations } from "next-intl";
import { BackLink } from "./back-link";

export function BackToInquiries() {
  const t = useTranslations("inquiries");
  return <BackLink href="/inquiries" label={t("inquiries-title")} />;
}
