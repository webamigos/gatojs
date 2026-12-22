import type { Resolver } from "node:dns/promises";

type HostResolver = Pick<Resolver, "resolve4" | "resolve6" | "cancel">;
type FamilyAnswer = readonly string[] | { code: string } | "hangs";

export interface FakeZone {
  host?: string;
  resolve4: FamilyAnswer | Promise<string[]>;
  resolve6: FamilyAnswer | Promise<string[]>;
}

function dnsError(code: string): Error {
  return Object.assign(new Error(`query ${code}`), { code });
}

export class FakeResolver {
  readonly #zone: FakeZone;
  readonly #cancelPending: (() => void)[] = [];
  readonly questions: string[] = [];
  cancelCalls = 0;

  constructor(zone: FakeZone) {
    this.#zone = zone;
  }

  resolve4(host: string): Promise<string[]> {
    this.questions.push(`A ${host}`);
    return this.#answer(host, this.#zone.resolve4);
  }

  resolve6(host: string): Promise<string[]> {
    this.questions.push(`AAAA ${host}`);
    return this.#answer(host, this.#zone.resolve6);
  }

  cancel(): void {
    this.cancelCalls += 1;
    this.#cancelPending.splice(0).forEach((cancel) => cancel());
  }

  asResolver(): HostResolver {
    return this as unknown as HostResolver;
  }

  #answer(host: string, answer: FakeZone["resolve4"]): Promise<string[]> {
    if (host !== (this.#zone.host ?? "hooks.example.com")) {
      return Promise.reject(dnsError("ENOTFOUND"));
    }
    if (answer === "hangs") {
      return new Promise((_resolve, reject) => {
        this.#cancelPending.push(() => reject(dnsError("ECANCELLED")));
      });
    }
    if (answer instanceof Promise) {
      return answer;
    }
    return "code" in answer
      ? Promise.reject(dnsError(answer.code))
      : Promise.resolve([...answer]);
  }
}
