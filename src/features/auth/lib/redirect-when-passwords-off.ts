import { redirect } from "@/i18n/routing";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";

export function redirectWhenPasswordsOff(locale: string): void {
  if (!passwordEnabled()) {
    redirect({ href: "/sign-in", locale });
  }
}
