import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const { mockRequireModuleAccess, managerProps } = vi.hoisted(() => ({
  mockRequireModuleAccess: vi.fn(),
  managerProps: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock("@/features/api-keys/services/queries/api-key-queries", () => ({
  listApiKeysQuery: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/features/api-keys/services/queries/call-log-queries", () => ({
  listApiKeyUsageQuery: async () => ({
    "key-1": { calls: 42, limited: true },
  }),
}));
vi.mock("@/features/api-keys/components/api-keys-manager", () => ({
  ApiKeysManager: (props: unknown) => {
    managerProps(props);
    return null;
  },
}));

import ApiKeysPage from "../page";

function contextWith(impersonatedBy: string | null) {
  return {
    userId: "u1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy,
  };
}

async function renderPage() {
  render(await ApiKeysPage({ params: Promise.resolve({ locale: "en" }) }));
}

describe("/api-keys impersonation wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes impersonating=true to ApiKeysManager when the session is impersonated", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextWith("u-super"));

    await renderPage();

    expect(managerProps).toHaveBeenCalledWith({
      keys: [],
      usage: { "key-1": { calls: 42, limited: true } },
      impersonating: true,
    });
  });

  it("passes impersonating=false to ApiKeysManager for a normal session", async () => {
    mockRequireModuleAccess.mockResolvedValue(contextWith(null));

    await renderPage();

    expect(managerProps).toHaveBeenCalledWith({
      keys: [],
      usage: { "key-1": { calls: 42, limited: true } },
      impersonating: false,
    });
  });
});
