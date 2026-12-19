import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { auth: { socialProviders: [{ id: "google" }] } },
}));
vi.mock("@/env", () => ({ env: {} }));
vi.mock("../social-provider-buttons", () => ({
  SocialProviderButtons: (props: {
    providers: { id: string; label: string }[];
  }) => (
    <ul>
      {props.providers.map((provider) => (
        <li key={provider.id}>{provider.label}</li>
      ))}
    </ul>
  ),
}));

import SocialProvidersContribution from "../social-providers-contribution";
import { slots } from "../../slots";

describe("social providers keys read from the process environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("renders the Google button when its keys exist only in process.env", async () => {
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "google-id-111");
    vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "google-secret-222");

    const element = await SocialProvidersContribution({
      locale: "en",
      mode: "sign-in",
    });
    render(<>{element}</>);

    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["Google"]);
  });

  it("renders nothing when the keys exist nowhere", async () => {
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "");
    vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "");

    const element = await SocialProvidersContribution({
      locale: "en",
      mode: "sign-in",
    });

    expect(element).toBeNull();
  });

  it("loads the contribution component as a module with a function default", async () => {
    const loaded = await slots[0].component();

    expect(typeof loaded.default).toBe("function");
  });
});
