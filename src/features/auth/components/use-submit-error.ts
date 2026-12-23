import { useState } from "react";

const CONNECTION_ERROR_KEY = "errors.connection";

export type SubmitValue = (value: string) => Promise<string | null>;

export function useSubmitError(submit: SubmitValue) {
  const [errorKey, setErrorKey] = useState<string | null>(null);

  async function send(value: string): Promise<void> {
    setErrorKey(null);
    try {
      setErrorKey(await submit(value));
    } catch {
      setErrorKey(CONNECTION_ERROR_KEY);
    }
  }

  return { errorKey, send };
}
