import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { slotConfigProblems, slotRegistry } from "@/shared/lib/modules/slots";
import { slotDefinitions } from "../slots";

const featureRoot = path.resolve(import.meta.dirname, "..");

const FORM_SLOT_IDS = [
  "auth.sign-in.header",
  "auth.sign-in.footer",
  "auth.sign-up.header",
  "auth.sign-up.footer",
  "auth.forgot-password.header",
  "auth.forgot-password.footer",
  "auth.reset-password.header",
  "auth.reset-password.footer",
];

const ALL_SLOT_IDS = ["auth.footer", ...FORM_SLOT_IDS, "auth.methods"];

const ANONYMOUS_SENTENCE =
  "Contributions render for anonymous visitors: a component must not read the session to show user data here.";

const Banner = () => null;

describe("auth slots", () => {
  it("declares auth.footer, the eight form slots and auth.methods as server slots", () => {
    expect(slotDefinitions).toHaveLength(10);
    expect([...slotDefinitions.map(({ id }) => id)].sort()).toEqual(
      [...ALL_SLOT_IDS].sort(),
    );
    expect(slotDefinitions.every(({ kind }) => kind === "server")).toBe(true);
  });

  it.each(ALL_SLOT_IDS)(
    "lists %s in extension-points.json as experimental",
    (id) => {
      const catalog = JSON.parse(
        fs.readFileSync(
          path.join(featureRoot, "extension-points.json"),
          "utf8",
        ),
      ) as {
        slots: Record<string, { stability: string; description: string }>;
      };

      expect(catalog.slots[id].stability).toBe("experimental");
      expect(catalog.slots[id].description.endsWith(ANONYMOUS_SENTENCE)).toBe(
        true,
      );
    },
  );

  it.each([...FORM_SLOT_IDS, "auth.methods"])(
    "has %s in the generated extension point catalog as an experimental auth slot",
    (id) => {
      const entries = extensionPoints.slots.filter((slot) => slot.key === id);

      expect(entries).toHaveLength(1);
      expect(entries[0].module).toBe("auth");
      expect(entries[0].stability).toBe("experimental");
      expect(entries[0].description.endsWith(ANONYMOUS_SENTENCE)).toBe(true);
    },
  );

  it("lets the config remove a contribution on sign-up and keeps the sign-in one", () => {
    const input = {
      slots: [
        { module: "auth", value: { slotDefinitions } },
        {
          module: "pages",
          value: {
            slots: [
              {
                slot: "auth.sign-up.header",
                id: "pages.signup-banner",
                priority: 10,
                component: () => Promise.resolve({ default: Banner }),
              },
              {
                slot: "auth.sign-in.header",
                id: "pages.signin-banner",
                priority: 10,
                component: () => Promise.resolve({ default: Banner }),
              },
            ],
          },
        },
      ],
      clientSlots: [],
    };
    const config = {
      modules: {
        auth: {
          slots: {
            "auth.sign-up.header": { "pages.signup-banner": null },
          },
        },
      },
    };

    expect(slotConfigProblems(input, config)).toEqual([]);
    expect(slotRegistry(input, config).map(({ id }) => id)).toEqual([
      "pages.signin-banner",
    ]);
    expect(
      slotRegistry(input, {})
        .map(({ id }) => id)
        .sort(),
    ).toEqual(["pages.signin-banner", "pages.signup-banner"]);
  });
});
