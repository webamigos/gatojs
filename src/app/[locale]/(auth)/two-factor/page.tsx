import { notFound } from "next/navigation";
import { twoFactorEnabled } from "@/shared/lib/app/two-factor-enabled";
import { TwoFactorForm } from "@/features/auth/components/two-factor-form";

interface TwoFactorPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function TwoFactorPage({
  searchParams,
}: TwoFactorPageProps) {
  if (!twoFactorEnabled()) {
    notFound();
  }
  const { next } = await searchParams;
  return <TwoFactorForm next={Array.isArray(next) ? next[0] : next} />;
}
