import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, touched } = vi.hoisted(() => ({
  getSession: vi.fn(),
  touched: vi.fn(),
}));

vi.mock("@/gato.config", async () => {
  const { configWithModuleDisabled } = await import("@/test/disabled-module");
  return configWithModuleDisabled("contacts");
});
vi.mock("@/shared/lib/auth", () => ({
  auth: { options: {}, api: { getSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: new Proxy({}, { get: (_target, name) => touched(name) }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/contacts/__tests__/next-fixture")).englishIntl,
);
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import { addEntryCommand } from "@/features/contacts/services/commands/add-entry-command";
import { deleteEntryCommand } from "@/features/contacts/services/commands/delete-entry-command";
import { updateEntryCommand } from "@/features/contacts/services/commands/update-entry-command";
import { GET, runtime } from "../route";

const ID = "0190a000-0000-7000-8000-000000000001";

beforeEach(() => touched.mockClear());

describe("the history of contact with contacts turned off", () => {
  it("answers 404 with an empty body before it reads the session", async () => {
    const response = await GET(
      new Request(`http://localhost/api/contacts/entries?companyId=${ID}`),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("");
    expect(getSession).not.toHaveBeenCalled();
  });

  it("runs on the Node.js runtime", () => {
    expect(runtime).toBe("nodejs");
  });

  it("takes no entry, no change and no removal", async () => {
    const fields = { kind: "note", text: "a", companyId: ID, personId: null };
    const version = "2027-03-01T09:00:00.000Z";

    for (const call of [
      () => addEntryCommand(fields),
      () => updateEntryCommand({ ...fields, id: ID, version }),
      () => deleteEntryCommand({ id: ID, version }),
    ]) {
      expect(await call()).toMatchObject({
        success: false,
        code: "contacts.save-failed",
      });
    }
    expect(getSession).not.toHaveBeenCalled();
    expect(touched).not.toHaveBeenCalled();
  });
});
