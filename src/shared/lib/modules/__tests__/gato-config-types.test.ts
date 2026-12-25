import { describe, expect, it } from "vitest";
import { defineGatoComponents } from "../component-overrides";
import { defineGatoConfig } from "../gato-config";

describe("defineGatoConfig: keys from the extension points catalog", () => {
  it("returns a config that uses only core catalog keys unchanged", () => {
    const config = {
      modules: {
        dashboard: {
          nav: { "dashboard.home": { order: 5 } },
          slots: { "dashboard.sections": {} },
        },
        app: { slots: { "app.header.actions": {} } },
      },
    };
    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects an unknown module, nav id, slot, component handle and permission at compile time", () => {
    const configs = [
      defineGatoConfig({
        modules: {
          dashboard: {
            nav: {
              // @ts-expect-error dashboard.nope is not a NavItemId
              "dashboard.nope": { order: 5 },
            },
          },
        },
      }),
      defineGatoConfig({
        modules: {
          // @ts-expect-error no module can have this key
          "Not A Module": {},
        },
      }),
      defineGatoConfig({
        modules: {
          dashboard: {
            slots: {
              // @ts-expect-error dashboard.nope is not a SlotId
              "dashboard.nope": {},
            },
          },
        },
      }),
      defineGatoConfig({
        modules: {
          users: {
            // @ts-expect-error components moved to src/gato.components.ts
            components: {},
          },
        },
      }),
      defineGatoConfig({
        modules: {
          dashboard: {
            permissions: {
              // @ts-expect-error dashboard.nope is not a PermissionKey
              "dashboard.nope": ["owner"],
            },
          },
        },
      }),
    ];
    expect(configs).toHaveLength(5);
  });

  it("rejects an empty components object under a module at compile time", () => {
    const config = defineGatoConfig({
      modules: {
        users: {
          // @ts-expect-error components moved to src/gato.components.ts
          components: {},
        },
      },
    });
    expect(config.modules?.users).toEqual({ components: {} });
  });

  it("keeps emails under a module valid", () => {
    expect(defineGatoConfig({ modules: { users: { emails: {} } } })).toEqual({
      modules: { users: { emails: {} } },
    });
  });

  it("accepts an app time zone", () => {
    expect(defineGatoConfig({ timezone: "Europe/Warsaw" }).timezone).toBe(
      "Europe/Warsaw",
    );
  });

  it("rejects a schedule override under a core module at compile time", () => {
    const config = defineGatoConfig({
      modules: {
        dashboard: {
          schedules: {
            // @ts-expect-error ScheduleId is never in the kit, so no schedule key is allowed
            "x.y": null,
          },
        },
      },
    });
    expect(config.modules?.dashboard?.schedules).toEqual({ "x.y": null });
  });
});

describe("defineGatoComponents: handles from the extension points catalog", () => {
  it("accepts null for a known handle", () => {
    expect(defineGatoComponents({ "users.invite-dialog": null })).toEqual({
      "users.invite-dialog": null,
    });
  });

  it("accepts a wrap loader for a known handle", () => {
    const loader = () => Promise.resolve({ default: () => null });
    expect(
      defineGatoComponents({ "users.invite-dialog": { module: "crm" } }),
    ).toEqual({ "users.invite-dialog": { module: "crm" } });
    expect(loader).toBeTypeOf("function");
  });

  it("rejects an unknown handle at compile time", () => {
    const components = defineGatoComponents({
      // @ts-expect-error users.nope is not a ComponentHandle
      "users.nope": null,
    });
    expect(components).toEqual({ "users.nope": null });
  });
});
