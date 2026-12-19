import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

export default async function SignInBanner(): Promise<ReactNode> {
  const t = await getTranslations("fixture");
  return <p>{t("sign-in-banner")}</p>;
}
