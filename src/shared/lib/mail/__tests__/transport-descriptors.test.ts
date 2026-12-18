import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { mailTransportDescriptorsOf } from "@/shared/lib/mail/transport-descriptors";

describe("mailTransportDescriptorsOf", () => {
  it("keeps a disabled module's transport as a disabled descriptor and carries detectFrom", () => {
    expect(
      mailTransportDescriptorsOf(
        [
          { module: "mail-ses", value: { id: "ses" } },
          {
            module: "mail-resend",
            value: { id: "resend", detectFrom: "RESEND_API_KEY" },
          },
        ],
        { modules: { "mail-ses": { enabled: false } } },
      ),
    ).toEqual([
      { id: "ses", module: "mail-ses", enabled: false },
      {
        id: "resend",
        module: "mail-resend",
        enabled: true,
        detectFrom: "RESEND_API_KEY",
      },
    ]);
  });

  it("treats a module as enabled when the config has no modules key", () => {
    expect(
      mailTransportDescriptorsOf(
        [{ module: "mail-ses", value: { id: "ses" } }],
        {},
      ),
    ).toEqual([{ id: "ses", module: "mail-ses", enabled: true }]);
  });

  it("treats a module as enabled when its config entry sets enabled: true or leaves it out", () => {
    expect(
      mailTransportDescriptorsOf(
        [
          { module: "mail-ses", value: { id: "ses" } },
          { module: "acme-mail", value: { id: "acme" } },
        ],
        { modules: { "mail-ses": { enabled: true }, "acme-mail": {} } },
      ),
    ).toEqual([
      { id: "ses", module: "mail-ses", enabled: true },
      { id: "acme", module: "acme-mail", enabled: true },
    ]);
  });

  it("disabling one module leaves the other module's descriptor enabled", () => {
    expect(
      mailTransportDescriptorsOf(
        [
          { module: "mail-ses", value: { id: "ses" } },
          { module: "acme-mail", value: { id: "acme" } },
        ],
        { modules: { "acme-mail": { enabled: false } } },
      ),
    ).toEqual([
      { id: "ses", module: "mail-ses", enabled: true },
      { id: "acme", module: "acme-mail", enabled: false },
    ]);
  });

  it("copies only id, module, enabled and detectFrom, never the transport's send function", () => {
    const send = async () => ({ id: null });
    const [descriptor] = mailTransportDescriptorsOf(
      [{ module: "mail-ses", value: { id: "ses", send } as { id: string } }],
      {},
    );

    expect(descriptor).toEqual({
      id: "ses",
      module: "mail-ses",
      enabled: true,
    });
    expect(Object.keys(descriptor).sort()).toEqual(["enabled", "id", "module"]);
  });

  it("returns an empty list for no entries", () => {
    expect(
      mailTransportDescriptorsOf([], {
        modules: { "mail-ses": { enabled: false } },
      }),
    ).toEqual([]);
  });

  it("keeps two transports with the same id from different modules, so the env check can name both", () => {
    expect(
      mailTransportDescriptorsOf(
        [
          { module: "mail-ses", value: { id: "ses" } },
          { module: "acme-mail", value: { id: "ses" } },
        ],
        {},
      ),
    ).toEqual([
      { id: "ses", module: "mail-ses", enabled: true },
      { id: "ses", module: "acme-mail", enabled: true },
    ]);
  });

  const moduleName = fc.constantFrom("mail-ses", "mail-resend", "acme-mail");

  test.prop([
    fc.array(
      fc.record({
        module: moduleName,
        value: fc.record({ id: fc.stringMatching(/^[a-z][a-z0-9-]{1,31}$/) }),
      }),
      { maxLength: 6 },
    ),
    fc.subarray(["mail-ses", "mail-resend", "acme-mail"]),
  ])(
    "every entry yields one descriptor in input order, disabled exactly when its module is disabled",
    (entries, disabled) => {
      const config = {
        modules: Object.fromEntries(
          disabled.map((name) => [name, { enabled: false }]),
        ),
      };

      const descriptors = mailTransportDescriptorsOf(entries, config);

      expect(descriptors).toHaveLength(entries.length);
      descriptors.forEach((descriptor, index) => {
        expect(descriptor.id).toBe(entries[index].value.id);
        expect(descriptor.module).toBe(entries[index].module);
        expect(descriptor.enabled).toBe(
          !disabled.includes(entries[index].module),
        );
      });
    },
  );
});
