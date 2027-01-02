"use client";

import { FormErrorPage } from "@/features/inquiries/components/form-error-page";

export default function FormError() {
  return <FormErrorPage onRetry={() => window.location.reload()} />;
}
