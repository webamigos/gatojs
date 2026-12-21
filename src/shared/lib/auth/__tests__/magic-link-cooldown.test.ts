import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  claimMagicLinkCooldown,
  MAGIC_LINK_COOLDOWN_SECONDS,
  magicLinkCooldownIdentifier,
} from "../magic-link-cooldown";

const KNOWN_IDENTIFIER =
  "throttle:magic-link:25f7e41ebbf138de7854fe2d8e80198fa18997ef6011874b419ed2d60a171820";

const NOW = new Date("2026-12-20T10:00:00.000Z");

type CooldownAdapter = Parameters<typeof claimMagicLinkCooldown>[0];

type Row = { identifier: string; value: string; expiresAt: Date };

function verificationStore(rows: Row[] = []) {
  const table = new Map(rows.map((row) => [row.identifier, row]));
  let clock = NOW;
  return {
    table,
    setClock(now: Date) {
      clock = now;
    },
    adapter: {
      findVerificationValue: async (identifier: string) => {
        const row = table.get(identifier) ?? null;
        if (row !== null && row.expiresAt.getTime() < clock.getTime()) {
          table.delete(identifier);
        }
        return row === null
          ? null
          : {
              id: `id-${identifier}`,
              createdAt: NOW,
              updatedAt: NOW,
              ...row,
            };
      },
      reserveVerificationValue: async (data: Row) => {
        if (table.has(data.identifier)) {
          return false;
        }
        table.set(data.identifier, data);
        return true;
      },
    } as unknown as CooldownAdapter,
  };
}

describe("magicLinkCooldownIdentifier", () => {
  it("is throttle:magic-link: and the SHA-256 hex of the lower-cased address", () => {
    expect(magicLinkCooldownIdentifier("Known@Example.com")).toBe(
      KNOWN_IDENTIFIER,
    );
  });

  it("is the same for the lower-case address", () => {
    expect(magicLinkCooldownIdentifier("known@example.com")).toBe(
      KNOWN_IDENTIFIER,
    );
  });

  it("differs for another address", () => {
    expect(magicLinkCooldownIdentifier("other@example.com")).not.toBe(
      KNOWN_IDENTIFIER,
    );
  });

  test.prop([fc.emailAddress()])(
    "never carries the address and always ends with 64 hex characters",
    (email) => {
      const identifier = magicLinkCooldownIdentifier(email);

      expect(identifier).toMatch(/^throttle:magic-link:[0-9a-f]{64}$/);
      expect(identifier).not.toContain(email.toLowerCase());
    },
  );

  test.prop([fc.emailAddress()])("ignores letter case", (email) => {
    expect(magicLinkCooldownIdentifier(email.toUpperCase())).toBe(
      magicLinkCooldownIdentifier(email.toLowerCase()),
    );
  });
});

describe("claimMagicLinkCooldown", () => {
  it("lasts 60 seconds", () => {
    expect(MAGIC_LINK_COOLDOWN_SECONDS).toBe(60);
  });

  it("lets the first request for an address mail and keeps a row until 10:01:00", async () => {
    const store = verificationStore();

    expect(
      await claimMagicLinkCooldown(store.adapter, "known@example.com", NOW),
    ).toBe(true);
    expect(store.table.get(KNOWN_IDENTIFIER)?.expiresAt).toEqual(
      new Date("2026-12-20T10:01:00.000Z"),
    );
  });

  it("refuses a second request for the same address inside the minute", async () => {
    const store = verificationStore();
    await claimMagicLinkCooldown(store.adapter, "known@example.com", NOW);

    expect(
      await claimMagicLinkCooldown(
        store.adapter,
        "Known@Example.com",
        new Date("2026-12-20T10:00:59.000Z"),
      ),
    ).toBe(false);
  });

  it("does not hold back another address", async () => {
    const store = verificationStore();
    await claimMagicLinkCooldown(store.adapter, "known@example.com", NOW);

    expect(
      await claimMagicLinkCooldown(store.adapter, "other@example.com", NOW),
    ).toBe(true);
  });

  it("purges an expired cooldown row before it reserves, so the next request may mail", async () => {
    const store = verificationStore([
      {
        identifier: KNOWN_IDENTIFIER,
        value: "1",
        expiresAt: new Date("2000-01-01T00:00:00.000Z"),
      },
    ]);

    expect(
      await claimMagicLinkCooldown(store.adapter, "known@example.com", NOW),
    ).toBe(true);
    expect(store.table.get(KNOWN_IDENTIFIER)?.expiresAt).toEqual(
      new Date("2026-12-20T10:01:00.000Z"),
    );
  });

  it("lets a request mail again once the minute is over", async () => {
    const store = verificationStore();
    await claimMagicLinkCooldown(store.adapter, "known@example.com", NOW);
    const later = new Date("2026-12-20T10:01:01.000Z");
    store.setClock(later);

    expect(
      await claimMagicLinkCooldown(store.adapter, "known@example.com", later),
    ).toBe(true);
  });
});
