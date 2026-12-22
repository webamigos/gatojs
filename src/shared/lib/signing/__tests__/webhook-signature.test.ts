import { afterEach, describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";
import * as signing from "@/shared/lib/signing";
import {
  createWebhookSecret,
  signWebhook,
  verifyWebhook,
} from "@/shared/lib/signing/webhook-signature";

const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const OLD_SECRET = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
const ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const TIMESTAMP = 1614265330;
const BODY = '{"test": 2432232314}';
const SIGNATURE = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
const OLD_SIGNATURE = "v1,d8asl+kiM8rGYv5f96CWaB7DltT12R+GlcKk/tAeKa8=";
const HEADERS = {
  "webhook-id": ID,
  "webhook-timestamp": "1614265330",
  "webhook-signature": SIGNATURE,
};
const EMPTY_KEY_SIGNATURE = "v1,woH/1mJtZGSMCmpFTxRYbStS24eLLD/oXIYr4PYyZ7g=";
const BAD_SECRETS = [
  ["an empty secret", ""],
  ["a prefix without a value", "whsec_"],
  ["only characters outside base64", "whsec_!!!"],
  ["no prefix", "MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"],
  [
    "a stray character in the base64",
    "whsec_MfKQ9r8GKYqrT!wjUPD8ILPZIo2LaLaSw",
  ],
  ["one base64 character too many", "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSwA"],
];

function verifyReference(
  overrides: Partial<Parameters<typeof verifyWebhook>[0]> = {},
) {
  return verifyWebhook({
    secrets: [SECRET],
    headers: HEADERS,
    body: BODY,
    now: () => 1614265330,
    ...overrides,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("signWebhook", () => {
  it("matches the Standard Webhooks reference vector", () => {
    expect(
      signWebhook({
        secrets: [SECRET],
        id: ID,
        timestamp: TIMESTAMP,
        body: BODY,
      }),
    ).toBe("v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=");
  });

  it("signs with every secret in order, separated by one space", () => {
    expect(
      signWebhook({
        secrets: [SECRET, OLD_SECRET],
        id: ID,
        timestamp: TIMESTAMP,
        body: BODY,
      }),
    ).toBe(
      "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE= v1,d8asl+kiM8rGYv5f96CWaB7DltT12R+GlcKk/tAeKa8=",
    );
  });

  it("signs a non-ASCII body as UTF-8", () => {
    expect(
      signWebhook({
        secrets: [SECRET],
        id: ID,
        timestamp: TIMESTAMP,
        body: '{"name":"Zażółć 🎉"}',
      }),
    ).toBe("v1,OiTVdPQTXR5jG2pjcxcOqVaoD2aR7FFtmAUEx1XzkgM=");
  });

  it("keeps the separator after the timestamp when the body is empty", () => {
    expect(
      signWebhook({
        secrets: [SECRET],
        id: ID,
        timestamp: TIMESTAMP,
        body: "",
      }),
    ).toBe("v1,v48jdbgvh29KJz2Qc+ghw8G6vG3nAKnujWBg8oM/62A=");
  });

  it.each(BAD_SECRETS)(
    "refuses %s without repeating it in the error",
    (_kind, secret) => {
      expect(() =>
        signWebhook({
          secrets: [secret],
          id: ID,
          timestamp: TIMESTAMP,
          body: BODY,
        }),
      ).toThrow(/^Webhook secret must be whsec_ followed by base64$/);
    },
  );

  it.each(BAD_SECRETS)(
    "refuses %s listed after a good secret",
    (_kind, secret) => {
      expect(() =>
        signWebhook({
          secrets: [SECRET, secret],
          id: ID,
          timestamp: TIMESTAMP,
          body: BODY,
        }),
      ).toThrow(/^Webhook secret must be whsec_ followed by base64$/);
    },
  );

  it("refuses to produce an unsigned message when there are no secrets", () => {
    expect(() =>
      signWebhook({ secrets: [], id: ID, timestamp: TIMESTAMP, body: BODY }),
    ).toThrow(/^Webhook signing needs at least one secret$/);
  });
});

describe("verifyWebhook", () => {
  it("accepts the reference message", () => {
    expect(verifyReference()).toEqual({ ok: true });
  });

  describe("signature", () => {
    it.each([
      ["body", { body: '{"test": 2432232315}' }],
      ["id", { headers: { ...HEADERS, "webhook-id": `${ID}x` } }],
      [
        "timestamp",
        { headers: { ...HEADERS, "webhook-timestamp": "1614265331" } },
      ],
      ["secret", { secrets: [OLD_SECRET] }],
    ])(
      "rejects the message when the %s differs from what was signed",
      (_part, overrides) => {
        expect(verifyReference(overrides)).toEqual({
          ok: false,
          problem: "signature",
        });
      },
    );

    it("rejects every message when there are no secrets", () => {
      expect(verifyReference({ secrets: [] })).toEqual({
        ok: false,
        problem: "signature",
      });
    });

    it.each([
      ["another version", "v1a,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="],
      ["version 2", "v2,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="],
      ["no version", "g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="],
      ["a version without a value", "v1"],
      ["an empty value", "v1,"],
      ["short base64", "v1,g0hM9SsE"],
      ["characters outside base64", "v1,!!!not base64!!!"],
      [
        "a non-ASCII character in a value of the right length",
        "v1,ł0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
      ],
      [
        "extra bytes after the right value",
        "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=AAAA",
      ],
      [
        "hex instead of base64",
        "v1,83484cf52b04f8e4cf2531adfed9882ad4b2665137b852442d594d20e2c9d4e1",
      ],
    ])("rejects a signature header with %s", (_kind, signature) => {
      expect(
        verifyReference({
          headers: { ...HEADERS, "webhook-signature": signature },
        }),
      ).toEqual({ ok: false, problem: "signature" });
    });

    it.each([
      ["a wrong v1 signature", `${OLD_SIGNATURE} ${SIGNATURE}`],
      ["a short v1 signature", `v1,AAAA ${SIGNATURE}`],
      ["another version", `v1a,AAAA ${SIGNATURE}`],
    ])("accepts a matching signature listed after %s", (_first, signature) => {
      expect(
        verifyReference({
          headers: { ...HEADERS, "webhook-signature": signature },
        }),
      ).toEqual({ ok: true });
    });

    it("accepts a matching signature listed before a wrong one", () => {
      expect(
        verifyReference({
          headers: {
            ...HEADERS,
            "webhook-signature": `${SIGNATURE} ${OLD_SIGNATURE}`,
          },
        }),
      ).toEqual({ ok: true });
    });

    it("rejects several signatures when none of them matches", () => {
      expect(
        verifyReference({
          headers: {
            ...HEADERS,
            "webhook-signature": `${OLD_SIGNATURE} v1,AAAA`,
          },
        }),
      ).toEqual({ ok: false, problem: "signature" });
    });

    it.each([
      ["old", OLD_SECRET],
      ["new", SECRET],
    ])(
      "a receiver with only the %s secret accepts a message signed during rotation",
      (_which, secret) => {
        const signature = signWebhook({
          secrets: [SECRET, OLD_SECRET],
          id: ID,
          timestamp: TIMESTAMP,
          body: BODY,
        });

        expect(
          verifyReference({
            secrets: [secret],
            headers: { ...HEADERS, "webhook-signature": signature },
          }),
        ).toEqual({ ok: true });
      },
    );

    it.each([
      ["first", [SECRET, OLD_SECRET]],
      ["second", [OLD_SECRET, SECRET]],
    ])(
      "accepts a message that matches the %s of two receiver secrets",
      (_position, secrets) => {
        expect(verifyReference({ secrets })).toEqual({ ok: true });
      },
    );
  });

  describe("bad receiver secrets", () => {
    it.each(BAD_SECRETS)(
      "%s matches neither the right signature nor one made with an empty key",
      (_kind, secret) => {
        expect(
          verifyReference({
            secrets: [secret],
            headers: {
              ...HEADERS,
              "webhook-signature": `${SIGNATURE} ${EMPTY_KEY_SIGNATURE}`,
            },
          }),
        ).toEqual({ ok: false, problem: "signature" });
      },
    );

    it.each(BAD_SECRETS)(
      "%s does not stop the right secret after it from matching",
      (_kind, secret) => {
        expect(verifyReference({ secrets: [secret, SECRET] })).toEqual({
          ok: true,
        });
      },
    );
  });

  describe("missing headers", () => {
    it.each(["webhook-id", "webhook-timestamp", "webhook-signature"])(
      "reports missing-header when %s is empty",
      (name) => {
        expect(
          verifyReference({ headers: { ...HEADERS, [name]: "" } }),
        ).toEqual({ ok: false, problem: "missing-header" });
      },
    );

    it.each([
      [
        "webhook-id",
        { "webhook-timestamp": "1614265330", "webhook-signature": SIGNATURE },
      ],
      [
        "webhook-timestamp",
        { "webhook-id": ID, "webhook-signature": SIGNATURE },
      ],
      [
        "webhook-signature",
        { "webhook-id": ID, "webhook-timestamp": "1614265330" },
      ],
    ])("reports missing-header without %s", (_name, headers) => {
      expect(verifyReference({ headers })).toEqual({
        ok: false,
        problem: "missing-header",
      });
    });

    it.each(["webhook-id", "webhook-timestamp", "webhook-signature"])(
      "reports missing-header when %s is undefined",
      (name) => {
        expect(
          verifyReference({ headers: { ...HEADERS, [name]: undefined } }),
        ).toEqual({ ok: false, problem: "missing-header" });
      },
    );
  });

  describe("timestamp", () => {
    it.each([
      ["300 s old", 1614265630],
      ["300 s in the future", 1614265030],
    ])("accepts a message %s", (_age, now) => {
      expect(verifyReference({ now: () => now })).toEqual({ ok: true });
    });

    it.each([
      ["301 s old", 1614265631],
      ["301 s in the future", 1614265029],
    ])("rejects a message %s", (_age, now) => {
      expect(verifyReference({ now: () => now })).toEqual({
        ok: false,
        problem: "timestamp",
      });
    });

    it.each([
      [10, 1614265340],
      [10, 1614265320],
      [600, 1614265930],
      [0, 1614265330],
    ])(
      "a tolerance of %i s accepts a message at its limit (now %i)",
      (toleranceSeconds, now) => {
        expect(verifyReference({ toleranceSeconds, now: () => now })).toEqual({
          ok: true,
        });
      },
    );

    it.each([
      [10, 1614265341],
      [10, 1614265319],
      [600, 1614265931],
      [0, 1614265331],
    ])(
      "a tolerance of %i s rejects a message one second past its limit (now %i)",
      (toleranceSeconds, now) => {
        expect(verifyReference({ toleranceSeconds, now: () => now })).toEqual({
          ok: false,
          problem: "timestamp",
        });
      },
    );

    it("rejects a non-numeric timestamp even when it is correctly signed", () => {
      expect(
        verifyReference({
          headers: {
            "webhook-id": ID,
            "webhook-timestamp": "not-a-number",
            "webhook-signature":
              "v1,ACfEINkdPi4E9xE1ZKNG+dobTFzrUYkNBMBpUOjvocM=",
          },
        }),
      ).toEqual({ ok: false, problem: "timestamp" });
    });

    it("rejects a timestamp with text after the number", () => {
      expect(
        verifyReference({
          headers: { ...HEADERS, "webhook-timestamp": "1614265330abc" },
        }),
      ).toEqual({ ok: false, problem: "timestamp" });
    });

    it.each([
      ["accepts a fresh message", "2021-02-25T15:02:10Z", { ok: true }],
      [
        "rejects a message 301 s old",
        "2021-02-25T15:07:11Z",
        { ok: false, problem: "timestamp" },
      ],
    ])(
      "%s by the system clock when now is not given",
      (_result, time, expected) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(time));

        expect(
          verifyWebhook({ secrets: [SECRET], headers: HEADERS, body: BODY }),
        ).toEqual(expected);
      },
    );
  });

  test.prop([
    fc.string({ unit: "binary" }),
    fc.integer({ min: 0, max: 4_102_444_800 }),
  ])(
    "accepts any body and timestamp signed with the same secret",
    (body, timestamp) => {
      const signature = signWebhook({
        secrets: [SECRET],
        id: ID,
        timestamp,
        body,
      });

      expect(
        verifyWebhook({
          secrets: [SECRET],
          headers: {
            "webhook-id": ID,
            "webhook-timestamp": String(timestamp),
            "webhook-signature": signature,
          },
          body,
          now: () => timestamp,
        }),
      ).toEqual({ ok: true });
    },
  );

  test.prop([fc.string({ unit: "grapheme" })])(
    "rejects any other body under the reference signature",
    (body) => {
      fc.pre(body !== BODY);

      expect(verifyReference({ body })).toEqual({
        ok: false,
        problem: "signature",
      });
    },
  );

  test.prop([fc.string({ unit: "binary" })])(
    "never throws or accepts an arbitrary signature header",
    (signature) => {
      expect(
        verifyReference({
          headers: { ...HEADERS, "webhook-signature": signature },
        }),
      ).toMatchObject({ ok: false });
    },
  );
});

describe("createWebhookSecret", () => {
  it("encodes 32 random bytes as base64 after the whsec_ prefix", () => {
    expect(createWebhookSecret(() => Buffer.alloc(32, 1))).toBe(
      "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
    );
  });

  it("asks the random source for 32 bytes", () => {
    expect(createWebhookSecret((bytes) => Buffer.alloc(bytes, 1))).toBe(
      "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
    );
  });

  it("creates a well-formed secret by default", () => {
    expect(createWebhookSecret()).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
  });

  it("creates a different secret on every call", () => {
    expect(createWebhookSecret()).not.toBe(createWebhookSecret());
  });
});

describe("signing entry point", () => {
  it("re-exports the signing functions", () => {
    expect(signing.createWebhookSecret).toBe(createWebhookSecret);
    expect(signing.signWebhook).toBe(signWebhook);
    expect(signing.verifyWebhook).toBe(verifyWebhook);
  });
});
