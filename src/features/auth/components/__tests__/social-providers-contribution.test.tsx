import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { providersConfig, envValues, captured } = vi.hoisted(() => ({
  providersConfig: { current: [] as Record<string, unknown>[] },
  envValues: { current: {} as Record<string, string> },
  captured: { props: [] as Record<string, unknown>[] },
}));

vi.mock("@/gato.config", () => ({
  default: {
    get auth() {
      return { socialProviders: providersConfig.current };
    },
  },
}));
vi.mock("@/env", () => ({
  env: new Proxy({}, { get: (_t, key) => envValues.current[String(key)] }),
}));
vi.mock("../social-provider-buttons", () => ({
  SocialProviderButtons: (props: {
    providers: { id: string; label: string }[];
  }) => {
    captured.props.push(props);
    return (
      <ul data-testid="buttons">
        {props.providers.map((provider) => (
          <li key={provider.id}>{provider.label}</li>
        ))}
      </ul>
    );
  },
}));

import SocialProvidersContribution from "../social-providers-contribution";

const KEYS = {
  AUTH_GOOGLE_CLIENT_ID: "google-id-111",
  AUTH_GOOGLE_CLIENT_SECRET: "google-secret-222",
  AUTH_GITHUB_CLIENT_ID: "github-id-333",
  AUTH_GITHUB_CLIENT_SECRET: "github-secret-444",
  AUTH_GITLAB_CLIENT_ID: "gitlab-id-555",
  AUTH_GITLAB_CLIENT_SECRET: "gitlab-secret-666",
};

async function renderContribution(
  context: Partial<{
    locale: string;
    mode: "sign-in" | "sign-up";
    invitationId?: string;
    next?: string;
  }> = {},
) {
  const element = await SocialProvidersContribution({
    locale: "en",
    mode: "sign-in",
    ...context,
  });
  return render(<>{element}</>);
}

function setKeys(values: Record<string, string>) {
  envValues.current = values;
  for (const [name, value] of Object.entries(values)) {
    process.env[name] = value;
  }
}

describe("social providers contribution", () => {
  beforeEach(() => {
    captured.props = [];
    providersConfig.current = [];
    envValues.current = {};
  });

  afterEach(() => {
    for (const name of Object.keys(KEYS)) {
      delete process.env[name];
    }
  });

  it("renders the configured providers in config order with labels", async () => {
    providersConfig.current = [
      { id: "github" },
      { id: "google" },
      { id: "gitlab", label: "GitLab" },
    ];
    setKeys(KEYS);

    await renderContribution();

    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["GitHub", "Google", "GitLab"]);
  });

  it("leaves out a listed provider without keys", async () => {
    providersConfig.current = [{ id: "google" }, { id: "github" }];
    setKeys({
      AUTH_GITHUB_CLIENT_ID: KEYS.AUTH_GITHUB_CLIENT_ID,
      AUTH_GITHUB_CLIENT_SECRET: KEYS.AUTH_GITHUB_CLIENT_SECRET,
    });

    await renderContribution();

    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["GitHub"]);
  });

  it("renders nothing when no provider is configured", async () => {
    const { container } = await renderContribution();

    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when providers are listed but none has keys", async () => {
    providersConfig.current = [{ id: "google" }];

    const { container } = await renderContribution();

    expect(container).toBeEmptyDOMElement();
  });

  it("hands the client only id and label of each provider", async () => {
    providersConfig.current = [
      { id: "google", hostedDomain: "example.com", scopes: ["email"] },
    ];
    setKeys(KEYS);

    await renderContribution();

    const props = captured.props[0];
    expect(props.providers).toStrictEqual([{ id: "google", label: "Google" }]);
    const serialized = JSON.stringify(props);
    expect(serialized).not.toContain("google-id-111");
    expect(serialized).not.toContain("google-secret-222");
    expect(serialized).not.toContain("example.com");
  });

  it("passes the slot context to the buttons", async () => {
    providersConfig.current = [{ id: "google" }];
    setKeys(KEYS);

    await renderContribution({
      locale: "pl",
      mode: "sign-up",
      invitationId: "11111111-1111-4111-8111-111111111111",
      next: "/users",
    });

    expect(captured.props[0]).toMatchObject({
      mode: "sign-up",
      locale: "pl",
      invitationId: "11111111-1111-4111-8111-111111111111",
      next: "/users",
    });
  });
});
