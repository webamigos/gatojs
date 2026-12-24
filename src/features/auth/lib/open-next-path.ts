import type { useRouter } from "@/i18n/routing";
import { nextDestination } from "@/shared/lib/auth/safe-next-path";

type Router = Pick<ReturnType<typeof useRouter>, "push">;

export function openNextPath(router: Router, next: unknown): void {
  const { path, locale } = nextDestination(next);
  if (locale === undefined) {
    router.push(path);
    return;
  }
  router.push(path, { locale });
}
