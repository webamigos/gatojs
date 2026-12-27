import { getTranslations } from "next-intl/server";

export default async function PartnerWelcomeCard({
  organizationId,
}: {
  organizationId: string;
}) {
  const t = await getTranslations("partners");
  return (
    <section data-organization-id={organizationId}>
      <h2 className="text-lg font-semibold">{t("welcome")}</h2>
    </section>
  );
}
