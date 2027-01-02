import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PublicInquiryForm } from "@/features/inquiries/components/public-inquiry-form";
import { publicFormAt } from "@/features/inquiries/services/public-form";

interface PublicFormPageProps {
  params: Promise<{ locale: string; address: string }>;
}

export async function generateMetadata({
  params,
}: PublicFormPageProps): Promise<Metadata> {
  const { address } = await params;
  const form = await publicFormAt(address);
  return form === null ? {} : { title: form.title };
}

export default async function PublicFormPage({ params }: PublicFormPageProps) {
  const { locale, address } = await params;
  setRequestLocale(locale);
  const form = await publicFormAt(address);
  if (form === null) {
    notFound();
  }
  return (
    <NextIntlClientProvider
      locale={form.locale}
      messages={await getMessages({ locale: form.locale })}
    >
      <div lang={form.locale}>
        <PublicInquiryForm address={address} form={form} />
      </div>
    </NextIntlClientProvider>
  );
}
