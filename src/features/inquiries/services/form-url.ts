import { env } from "@/env";
import { formAddress, type FormAddress } from "./form-address";

export function formUrl(form: FormAddress): string {
  return `${env.APP_URL.replace(/\/$/, "")}/forms/${formAddress(form)}`;
}
