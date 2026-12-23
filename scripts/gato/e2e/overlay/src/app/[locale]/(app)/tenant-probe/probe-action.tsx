"use client";

import { useActionState } from "react";

interface ProbeActionProps {
  label: string;
  testId: string;
  organizationId: string;
  action: (previous: string, formData: FormData) => Promise<string>;
}

export function ProbeAction({
  label,
  testId,
  organizationId,
  action,
}: ProbeActionProps) {
  const [result, submit] = useActionState(action, "idle");
  return (
    <form action={submit}>
      <input type="hidden" name="organization" value={organizationId} />
      <button type="submit">{label}</button>
      <span data-testid={testId}>{result}</span>
    </form>
  );
}
