import { resolveTargetEnv } from "@gatojs/env";
import { notFound } from "next/navigation";
import { getMessages, setRequestLocale } from "next-intl/server";
import { DevConsolePopout } from "@/features/devtools/client";
import { isDevtoolsEnabled } from "@/features/devtools/services/enabled";

interface DevtoolsPopoutPageProps {
  params: Promise<{ locale: string }>;
}

export default async function DevtoolsPopoutPage({
  params,
}: DevtoolsPopoutPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (process.env.NODE_ENV !== "development" || !isDevtoolsEnabled()) {
    return notFound();
  }
  return (
    <DevConsolePopout
      targetEnv={resolveTargetEnv(process.env)}
      locale={locale}
      appMessages={await getMessages()}
    />
  );
}
