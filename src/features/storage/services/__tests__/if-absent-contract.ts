import { getEventListeners } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { beforeEach, describe, expect, it } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import {
  bytes,
  closedSource,
  openSource,
  outcomeOf,
  settledWithinASecond,
  storedText,
  text,
} from "./object-stream-contract";

const ALREADY_EXISTS = {
  name: "StorageObjectExistsError",
  message: "An object with this key already exists",
};

export function describeIfAbsentWrites(options: {
  label: string;
  open: () => ObjectStorage;
  refusesBeforeTheEnd: boolean;
  letsOthersWriteMeanwhile: boolean;
  raceRounds: number;
}): void {
  describe(`writes with ifAbsent on ${options.label}`, () => {
    let storage: ObjectStorage;
    let directory: string;
    let key: string;

    beforeEach(() => {
      storage = options.open();
      directory = `orgs/org1/absent-${crypto.randomUUID()}/`;
      key = `${directory}a.txt`;
    });

    const absent = (contentLength: number) => ({
      ...text(contentLength),
      ifAbsent: true as const,
    });

    async function listedKeys(): Promise<string[]> {
      return (await storage.list(directory)).items.map((item) => item.key);
    }

    it("stores the object when the key is free", async () => {
      await expect(
        storage.putStream(
          key,
          closedSource(bytes("abc"), bytes("def")),
          absent(6),
        ),
      ).resolves.toBeUndefined();

      expect(await storedText(storage, key)).toBe("abcdef");
      expect(await listedKeys()).toEqual([key]);
    });

    it.each([
      ["written with put", false],
      ["written with ifAbsent", true],
    ])(
      "refuses a key that holds an object %s, and keeps that object",
      async (_label, first) => {
        if (first) {
          await storage.putStream(key, closedSource(bytes("old")), absent(3));
        } else {
          await storage.put(key, bytes("old"), "text/plain");
        }

        const outcome = await settledWithinASecond(
          outcomeOf(
            storage.putStream(key, closedSource(bytes("abcdef")), absent(6)),
          ),
        );

        expect(outcome).toBeInstanceOf(Error);
        expect(outcome).toMatchObject(ALREADY_EXISTS);
        expect(await storedText(storage, key)).toBe("old");
        expect(await listedKeys()).toEqual([key]);
      },
    );

    it("refuses to write over an object of zero bytes", async () => {
      await storage.put(key, bytes(""), "text/plain");

      const outcome = await outcomeOf(
        storage.putStream(key, closedSource(bytes("abcdef")), absent(6)),
      );

      expect(outcome).toMatchObject(ALREADY_EXISTS);
      expect(await storage.size(key)).toBe(0);
    });

    it("refuses an object of zero bytes for a key that is taken", async () => {
      await storage.put(key, bytes("old"), "text/plain");

      const outcome = await outcomeOf(
        storage.putStream(key, closedSource(), absent(0)),
      );

      expect(outcome).toMatchObject(ALREADY_EXISTS);
      expect(await storedText(storage, key)).toBe("old");
    });

    it.runIf(options.refusesBeforeTheEnd)(
      "cancels the source of a refused write while it is still open",
      async () => {
        await storage.put(key, bytes("old"), "text/plain");
        const source = openSource();
        source.push("abc");

        const outcome = await settledWithinASecond(
          outcomeOf(storage.putStream(key, source.stream, absent(6))),
        );

        expect(outcome).toMatchObject(ALREADY_EXISTS);
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(await storedText(storage, key)).toBe("old");
      },
    );

    it.runIf(options.letsOthersWriteMeanwhile)(
      "refuses a key that was taken while the write was running",
      async () => {
        const source = openSource();
        source.push("abc");
        const outcome = outcomeOf(
          storage.putStream(key, source.stream, absent(6)),
        );
        await delay(50);
        await storage.put(key, bytes("other"), "text/plain");
        source.push("def");
        source.close();

        expect(await settledWithinASecond(outcome)).toMatchObject(
          ALREADY_EXISTS,
        );
        expect(await storedText(storage, key)).toBe("other");
        expect(await listedKeys()).toEqual([key]);
      },
    );

    it("shows nothing under the key while the write is running", async () => {
      const source = openSource();
      source.push("abc");
      const outcome = outcomeOf(
        storage.putStream(key, source.stream, absent(6)),
      );
      await delay(50);
      const during = await listedKeys();
      source.push("def");
      source.close();

      expect(await outcome).toBe("stored");
      expect(during).toEqual([]);
      expect(await storedText(storage, key)).toBe("abcdef");
    });

    it("keeps the key free after a write that failed", async () => {
      const failure = new Error("the sender went away");
      const source = openSource();
      source.push("abc");
      const failed = outcomeOf(
        storage.putStream(key, source.stream, absent(6)),
      );
      await delay(20);
      source.fail(failure);

      expect(await failed).toBe(failure);
      expect(await storage.getStream(key)).toBeNull();
      expect(
        await outcomeOf(
          storage.putStream(key, closedSource(bytes("second")), absent(6)),
        ),
      ).toBe("stored");
      expect(await storedText(storage, key)).toBe("second");
    });

    it("still replaces the object without the option", async () => {
      await storage.putStream(key, closedSource(bytes("old")), absent(3));

      await storage.putStream(key, closedSource(bytes("abcdef")), text(6));

      expect(await storedText(storage, key)).toBe("abcdef");
    });

    it("leaves no abort listener on the signal after a refused write", async () => {
      await storage.put(key, bytes("old"), "text/plain");
      const { signal } = new AbortController();

      const outcome = await outcomeOf(
        storage.putStream(key, closedSource(bytes("abcdef")), {
          ...absent(6),
          signal,
        }),
      );

      expect(outcome).toMatchObject(ALREADY_EXISTS);
      expect(getEventListeners(signal, "abort")).toEqual([]);
    });

    it("lets exactly one of two writes that start together win, with its whole body", async () => {
      for (let round = 0; round < options.raceRounds; round += 1) {
        const raced = `${directory}race-${round}.txt`;

        const outcomes = await Promise.all([
          outcomeOf(
            storage.putStream(
              raced,
              closedSource(bytes("first "), bytes("body")),
              absent(10),
            ),
          ),
          outcomeOf(
            storage.putStream(
              raced,
              closedSource(bytes("the "), bytes("second "), bytes("one")),
              absent(14),
            ),
          ),
        ]);

        if (outcomes[0] === "stored") {
          expect(outcomes[1]).toMatchObject(ALREADY_EXISTS);
          expect(await storedText(storage, raced)).toBe("first body");
        } else {
          expect(outcomes[0]).toMatchObject(ALREADY_EXISTS);
          expect(outcomes[1]).toBe("stored");
          expect(await storedText(storage, raced)).toBe("the second one");
        }
      }
    });
  });
}
