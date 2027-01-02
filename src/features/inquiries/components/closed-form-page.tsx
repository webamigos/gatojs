import { useTranslations } from "next-intl";

export function ClosedFormPage() {
  const t = useTranslations("inquiries");
  return (
    <h1 className="text-lg font-medium text-balance">
      {t("errors.form-closed")}
    </h1>
  );
}
