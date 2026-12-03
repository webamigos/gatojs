export class WorkerUnavailableError extends Error {
  name = "WorkerUnavailableError";

  constructor(facility: string) {
    super(`${facility} is not available in the worker`);
  }
}
