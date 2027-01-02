import { dateColumnToDay } from "@/shared/lib/timezone";

export function periodOf({
  validFrom,
  validTo,
}: {
  validFrom: Date | null;
  validTo: Date | null;
}): { validFrom: string | null; validTo: string | null } {
  return {
    validFrom: validFrom && dateColumnToDay(validFrom),
    validTo: validTo && dateColumnToDay(validTo),
  };
}
