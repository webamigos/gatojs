import { describe, expect, it } from "vitest";
import { defineGatoConfig } from "../gato-config";

describe("defineGatoConfig: keys from the extension points catalog", () => {
  it("returns a config that uses only core catalog keys unchanged", () => {
    const config = {
      modules: {
        dashboard: {
          nav: { "dashboard.home": { order: 5 } },
          slots: { "dashboard.sections": {} },
        },
        users: { components: { "users.invite-dialog": null } },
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
          // @ts-expect-error billing is not a ModuleKey
          billing: {},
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
            components: {
              // @ts-expect-error users.nope is not a ComponentHandle
              "users.nope": null,
            },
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
