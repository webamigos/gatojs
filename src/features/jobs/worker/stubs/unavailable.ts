import { WorkerUnavailableError } from "@/shared/lib/jobs/worker-unavailable-error";

export function unavailable(facility: string): (...args: unknown[]) => never {
  return () => {
    throw new WorkerUnavailableError(facility);
  };
}
