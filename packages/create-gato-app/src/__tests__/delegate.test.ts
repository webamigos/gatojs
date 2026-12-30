import { describe, expect, it } from "vitest";
import { gatoCreateCommand } from "../delegate.js";

describe("gatoCreateCommand", () => {
  it("buduje pełne wywołanie gato create z odpowiedziami w formie --flaga=wartość i kitem na końcu", () => {
    expect(
      gatoCreateCommand({
        nodePath: "/n",
        gatoBin: "/g.mjs",
        kitDir: "/k",
        projectDir: "/w/acme-shop",
        slug: "acme-shop",
        answers: {
          modules: ["uploads"],
          locales: ["pl", "en"],
          defaultLocale: "pl",
          title: "Acme Shop",
          adminEmail: "a@b.co",
        },
        cliSource: "/c.tgz",
      }),
    ).toEqual({
      command: "/n",
      args: [
        "/g.mjs",
        "create",
        "/w/acme-shop",
        "--yes",
        "--no-install",
        "--no-git",
        "--modules=uploads",
        "--locales=pl,en",
        "--default-locale=pl",
        "--title=Acme Shop",
        "--name=acme-shop",
        "--admin-email=a@b.co",
        "--cli-source=/c.tgz",
        "--source=/k",
      ],
    });
  });

  it("bez e-maila i źródła CLI pomija te dwie flagi, a pusta lista modułów daje --modules=", () => {
    expect(
      gatoCreateCommand({
        nodePath: "/n",
        gatoBin: "/g.mjs",
        kitDir: "/k",
        projectDir: "/w/acme-shop",
        slug: "acme-shop",
        answers: {
          modules: [],
          locales: ["pl"],
          defaultLocale: "pl",
          title: "Acme Shop",
          adminEmail: null,
        },
        cliSource: null,
      }),
    ).toEqual({
      command: "/n",
      args: [
        "/g.mjs",
        "create",
        "/w/acme-shop",
        "--yes",
        "--no-install",
        "--no-git",
        "--modules=",
        "--locales=pl",
        "--default-locale=pl",
        "--title=Acme Shop",
        "--name=acme-shop",
        "--source=/k",
      ],
    });
  });

  it("kilka modułów łączy przecinkiem w podanej kolejności", () => {
    const { args } = gatoCreateCommand({
      nodePath: "/n",
      gatoBin: "/g.mjs",
      kitDir: "/k",
      projectDir: "/w/acme-shop",
      slug: "acme-shop",
      answers: {
        modules: ["demo", "needs-demo", "uploads"],
        locales: ["pl"],
        defaultLocale: "pl",
        title: "-Acme",
        adminEmail: null,
      },
      cliSource: null,
    });
    expect(args).toContain("--modules=demo,needs-demo,uploads");
    expect(args).toContain("--title=-Acme");
    expect(args).not.toContain("-Acme");
  });

  it("passes the checkout as --source= and never as --kit=", () => {
    const { args } = gatoCreateCommand({
      nodePath: "/n",
      gatoBin: "/g.mjs",
      kitDir: "/k",
      projectDir: "/w/app",
      slug: "app",
      answers: {
        modules: [],
        locales: ["pl"],
        defaultLocale: "pl",
        title: "App",
        adminEmail: null,
      },
      cliSource: null,
    });
    expect(args.filter((arg) => arg.startsWith("--source="))).toEqual([
      "--source=/k",
    ]);
    expect(args.some((arg) => arg.startsWith("--kit"))).toBe(false);
  });

  it("nigdy nie uruchamia wa.mjs kitu", () => {
    const { args } = gatoCreateCommand({
      nodePath: "/n",
      gatoBin: "/nm/gato-cli/dist/gato.mjs",
      kitDir: "/k",
      projectDir: "/w/app",
      slug: "app",
      answers: {
        modules: [],
        locales: ["pl"],
        defaultLocale: "pl",
        title: "App",
        adminEmail: null,
      },
      cliSource: null,
    });
    expect(args.some((arg) => arg.includes("wa.mjs"))).toBe(false);
  });

  it("passes the chosen locales and a default that is not the first one", () => {
    const { args } = gatoCreateCommand({
      nodePath: "/n",
      gatoBin: "/g.mjs",
      kitDir: "/k",
      projectDir: "/w/app",
      slug: "app",
      answers: {
        modules: [],
        locales: ["en", "pl", "cs"],
        defaultLocale: "pl",
        title: "App",
        adminEmail: null,
      },
      cliSource: null,
    });
    expect(args).toContain("--locales=en,pl,cs");
    expect(args).toContain("--default-locale=pl");
    expect(
      args.filter((arg) => arg.startsWith("--default-locale")),
    ).toHaveLength(1);
  });

  it("passes the slug as --name= right after --title=, also when the folder has another name", () => {
    const { args } = gatoCreateCommand({
      nodePath: "/n",
      gatoBin: "/g.mjs",
      kitDir: "/k",
      projectDir: "/w/acme/frontend",
      slug: "acme-portal",
      answers: {
        modules: [],
        locales: ["en"],
        defaultLocale: "en",
        title: "Acme",
        adminEmail: "a@b.co",
      },
      cliSource: null,
    });
    expect(args).toEqual([
      "/g.mjs",
      "create",
      "/w/acme/frontend",
      "--yes",
      "--no-install",
      "--no-git",
      "--modules=",
      "--locales=en",
      "--default-locale=en",
      "--title=Acme",
      "--name=acme-portal",
      "--admin-email=a@b.co",
      "--source=/k",
    ]);
  });
});
