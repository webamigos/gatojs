import { describe, expect, it } from "vitest";
import { parseCliArgs, USAGE, type CreateCliArgs } from "../args.js";

const DEFAULTS: CreateCliArgs = {
  kind: "create",
  target: "my-app",
  gatoVersion: null,
  source: null,
  modules: null,
  locales: null,
  defaultLocale: null,
  title: null,
  name: null,
  adminEmail: null,
  yes: false,
  setup: false,
  install: true,
  docker: true,
  git: true,
  cliSource: null,
  storage: null,
  s3Endpoint: null,
  s3AccessKeyId: null,
  s3SecretAccessKey: null,
  mailProvider: null,
  smtpHost: null,
  smtpPort: null,
  smtpUser: null,
  smtpPass: null,
  resendApiKey: null,
  sesRegion: null,
  database: null,
  databaseUrl: null,
};

describe("parseCliArgs: pomoc i wersja", () => {
  it.each([
    [["--help"]],
    [["-h"]],
    [["my-app", "--help"]],
    [["my-app", "--yes", "-h"]],
  ])("%j zwraca pomoc", (argv) => {
    expect(parseCliArgs(argv)).toEqual({ kind: "help" });
  });

  it.each([[["--version"]], [["-v"]], [["my-app", "--version"]]])(
    "%j zwraca wersję",
    (argv) => {
      expect(parseCliArgs(argv)).toEqual({ kind: "version" });
    },
  );

  it.each([
    [["--version", "--help"]],
    [["--help", "--version"]],
    [["-v", "-h"]],
  ])("%j woli pomoc niż wersję", (argv) => {
    expect(parseCliArgs(argv)).toEqual({ kind: "help" });
  });
});

describe("parseCliArgs: katalog projektu", () => {
  it("sam katalog daje wartości domyślne", () => {
    expect(parseCliArgs(["my-app"])).toStrictEqual(DEFAULTS);
  });

  it("no arguments give a null target and the defaults", () => {
    expect(parseCliArgs([])).toStrictEqual({ ...DEFAULTS, target: null });
  });

  it.each([
    [[""], {}],
    [["--yes"], { yes: true }],
    [["", "--yes"], { yes: true }],
    [["--title", "Acme"], { title: "Acme" }],
    [["--source", "../gatojs"], { source: "../gatojs" }],
  ])("%j without a directory gives a null target", (argv, overrides) => {
    expect(parseCliArgs(argv)).toStrictEqual({
      ...DEFAULTS,
      ...overrides,
      target: null,
    });
  });

  it("drugi argument pozycyjny jest odrzucony", () => {
    expect(() => parseCliArgs(["my-app", "other"])).toThrow(
      "Unexpected argument: other",
    );
  });

  it("a second positional is rejected by its value", () => {
    expect(() => parseCliArgs(["a", "b"])).toThrow(
      new Error("Unexpected argument: b"),
    );
  });

  it.each([
    [["--title", "Acme App", "my-app"]],
    [["--modules", "uploads", "my-app"]],
    [["--cli-source", "/t/x.tgz", "my-app"]],
  ])("%j nie bierze wartości flagi za katalog", (argv) => {
    expect(parseCliArgs(argv)).toMatchObject({
      kind: "create",
      target: "my-app",
    });
  });

  it("nieznana flaga jest odrzucona", () => {
    expect(() => parseCliArgs(["my-app", "--nope"])).toThrow(
      "Unknown option: --nope",
    );
  });

  it("an unknown option points to --help", () => {
    expect(() => parseCliArgs(["my-app", "--foo"])).toThrow(
      new Error(
        "Unknown option: --foo. Run create-gato-app --help for the list of options.",
      ),
    );
  });

  it("nieznana flaga z wartością po = jest odrzucona po nazwie", () => {
    expect(() => parseCliArgs(["my-app", "--frobnicate=1"])).toThrow(
      /^Unknown option: --frobnicate/,
    );
  });

  it.each([
    "--title",
    "--modules",
    "--locales",
    "--default-locale",
    "--admin-email",
    "--cli-source",
    "--storage",
    "--s3-endpoint",
    "--mail-provider",
    "--smtp-host",
    "--smtp-port",
    "--smtp-user",
    "--smtp-pass",
    "--resend-api-key",
    "--database",
    "--database-url",
  ])("%s na końcu bez wartości jest odrzucone", (flag) => {
    expect(() => parseCliArgs(["my-app", flag])).toThrow(
      `${flag} needs a value`,
    );
  });
});

describe("parseCliArgs: --modules", () => {
  it("pusty napis to pusta lista modułów", () => {
    expect(parseCliArgs(["my-app", "--modules", ""])).toMatchObject({
      modules: [],
    });
  });

  it("lista po przecinku jest przycięta", () => {
    expect(
      parseCliArgs(["my-app", "--modules", "api-keys, uploads"]),
    ).toMatchObject({
      modules: ["api-keys", "uploads"],
    });
  });

  it.each(["none", "NONE", " None "])(
    "--modules %j means no modules, like the None option",
    (value) => {
      expect(parseCliArgs(["my-app", "--modules", value])).toMatchObject({
        modules: [],
      });
    },
  );

  it("--modules=none means no modules", () => {
    expect(parseCliArgs(["my-app", "--modules=none"])).toMatchObject({
      modules: [],
    });
  });

  it("działa forma --modules=wartość", () => {
    expect(parseCliArgs(["my-app", "--modules=uploads"])).toMatchObject({
      modules: ["uploads"],
    });
  });
});

describe("parseCliArgs: --locales and --default-locale", () => {
  it.each([
    ["en", ["en"]],
    ["pl", ["pl"]],
    ["de", ["de"]],
    ["pl,en", ["pl", "en"]],
    ["de,en", ["de", "en"]],
    ["pt-BR, es-419,fil", ["pt-BR", "es-419", "fil"]],
  ])("%s gives %j", (value, expected) => {
    expect(parseCliArgs(["my-app", "--locales", value])).toMatchObject({
      locales: expected,
    });
  });

  it.each([
    ["en_us", 'invalid locale "en_us": use "en-US"'],
    ["EN", 'invalid locale "EN": use "en"'],
    ["pl,pt-br", 'invalid locale "pt-br": use "pt-BR"'],
    [
      "english",
      'invalid locale "english": use a language code like "en" or "pt-BR"',
    ],
  ])("%s is rejected with %s", (value, message) => {
    expect(() => parseCliArgs(["my-app", "--locales", value])).toThrow(message);
  });

  it("two invalid codes are both reported in one message", () => {
    expect(() => parseCliArgs(["my-app", "--locales", "EN,en_us"])).toThrow(
      new Error(
        'invalid locale "EN": use "en"; invalid locale "en_us": use "en-US"',
      ),
    );
  });

  it("a default outside two locales names both of them", () => {
    expect(() =>
      parseCliArgs(["my-app", "--locales", "de,pl", "--default-locale", "en"]),
    ).toThrow(new Error('default locale "en" is not in locales: de, pl'));
  });

  it.each(["en,en", "pl,en,pl"])("%s is rejected as a duplicate", (value) => {
    expect(() => parseCliArgs(["my-app", "--locales", value])).toThrow(
      "locales must not contain duplicates",
    );
  });

  it('--locales "" is rejected as empty', () => {
    expect(() => parseCliArgs(["my-app", "--locales", ""])).toThrow(
      "locales must not be empty",
    );
  });

  it("--default-locale is read next to --locales", () => {
    expect(
      parseCliArgs(["my-app", "--locales", "de,en", "--default-locale", "de"]),
    ).toMatchObject({ locales: ["de", "en"], defaultLocale: "de" });
  });

  it("--default-locale alone is kept for the wizard", () => {
    expect(parseCliArgs(["my-app", "--default-locale=pl"])).toMatchObject({
      locales: null,
      defaultLocale: "pl",
    });
  });

  it("--default-locale with an invalid code is rejected with the canonical form", () => {
    expect(() => parseCliArgs(["my-app", "--default-locale", "pt_br"])).toThrow(
      'invalid locale "pt_br": use "pt-BR"',
    );
  });

  it("the usage documents --locales <codes> and --default-locale <code> without the Polish requirement", () => {
    expect(USAGE).toContain("--locales <codes>");
    expect(USAGE).toContain("--default-locale <code>");
    expect(USAGE).not.toContain("pl is required");
  });

  it("--default-locale outside --locales is rejected naming the locales", () => {
    expect(() =>
      parseCliArgs(["my-app", "--locales", "de", "--default-locale", "en"]),
    ).toThrow('default locale "en" is not in locales: de');
  });
});

describe("parseCliArgs: --title i --admin-email", () => {
  it("tytuł jest przycięty", () => {
    expect(parseCliArgs(["my-app", "--title", "  Acme  "])).toMatchObject({
      title: "Acme",
    });
  });

  it("działa forma --title=wartość ze spacjami", () => {
    expect(parseCliArgs(["my-app", "--title=Acme Shop"])).toMatchObject({
      title: "Acme Shop",
    });
  });

  it.each(['A"B', "A$B", "x".repeat(61), "   "])(
    "niepoprawny tytuł %j jest odrzucony z przedrostkiem --title",
    (value) => {
      expect(() => parseCliArgs(["my-app", "--title", value])).toThrow(
        /^--title: /,
      );
    },
  );

  it("an invalid title names the flag once, without a second Title label", () => {
    expect(() => parseCliArgs(["my-app", "--title", 'A"B'])).toThrow(
      new Error(
        "--title: use 1-60 characters without quotes, backslashes, <, >, $, backticks or control characters",
      ),
    );
  });

  it("an invalid admin email names the flag once, without a second Admin email label", () => {
    expect(() => parseCliArgs(["my-app", "--admin-email", "nope"])).toThrow(
      new Error("--admin-email: expected an address like admin@example.com"),
    );
  });

  it("poprawny e-mail jest zachowany", () => {
    expect(parseCliArgs(["my-app", "--admin-email", "a@b.co"])).toMatchObject({
      adminEmail: "a@b.co",
    });
  });

  it.each(["nope", "a@b", "a b@example.com"])(
    "niepoprawny e-mail %j jest odrzucony z przedrostkiem --admin-email",
    (value) => {
      expect(() => parseCliArgs(["my-app", "--admin-email", value])).toThrow(
        /^--admin-email: /,
      );
    },
  );
});

describe("parseCliArgs: instalacja, Docker, git i setup", () => {
  it.each([["--skip-install"], ["--no-install"]])(
    "%s wyłącza instalację i Dockera",
    (flag) => {
      expect(parseCliArgs(["my-app", flag])).toStrictEqual({
        ...DEFAULTS,
        install: false,
        docker: false,
      });
    },
  );

  it("--skip-docker wyłącza tylko Dockera", () => {
    expect(parseCliArgs(["my-app", "--skip-docker"])).toStrictEqual({
      ...DEFAULTS,
      docker: false,
    });
  });

  it("--no-git wyłącza git", () => {
    expect(parseCliArgs(["my-app", "--no-git"])).toStrictEqual({
      ...DEFAULTS,
      git: false,
    });
  });

  it("--yes ustawia yes", () => {
    expect(parseCliArgs(["my-app", "--yes"])).toStrictEqual({
      ...DEFAULTS,
      yes: true,
    });
  });

  it("--setup ustawia setup", () => {
    expect(parseCliArgs(["my-app", "--setup"])).toStrictEqual({
      ...DEFAULTS,
      setup: true,
    });
  });

  it.each([
    [["my-app", "--setup", "--skip-install"]],
    [["my-app", "--setup", "--skip-docker"]],
    [["my-app", "--skip-docker", "--setup"]],
    [["my-app", "--no-install", "--setup"]],
  ])("%j jest sprzeczne", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(
      "--setup needs npm install and Docker; drop --skip-install/--skip-docker",
    );
  });

  it("--cli-source zapisuje ścieżkę", () => {
    expect(parseCliArgs(["my-app", "--cli-source", "x.tgz"])).toMatchObject({
      cliSource: "x.tgz",
    });
  });

  it("działa forma --cli-source=ścieżka", () => {
    expect(parseCliArgs(["--cli-source=/t/x.tgz", "my-app"])).toMatchObject({
      cliSource: "/t/x.tgz",
      target: "my-app",
    });
  });
});

describe("parseCliArgs: magazyn plików", () => {
  it.each([
    ["s3", "s3"],
    ["local", "local"],
  ])("--storage %s daje %s", (value, expected) => {
    expect(parseCliArgs(["my-app", "--storage", value])).toMatchObject({
      storage: expected,
    });
  });

  it("--storage gcs jest odrzucone", () => {
    expect(() => parseCliArgs(["my-app", "--storage", "gcs"])).toThrow(
      "--storage: use local or s3",
    );
  });

  it.each([
    ["--s3-endpoint", "https://s3.example.com"],
    ["--s3-access-key-id", "AK"],
    ["--s3-secret-access-key", "SK"],
  ])("%s bez --storage s3 jest odrzucone", (flag, value) => {
    expect(() => parseCliArgs(["my-app", flag, value])).toThrow(
      `${flag} needs --storage s3`,
    );
    expect(() =>
      parseCliArgs(["my-app", "--storage", "local", flag, value]),
    ).toThrow(`${flag} needs --storage s3`);
  });

  it("endpoint spoza http(s) jest odrzucony", () => {
    expect(() =>
      parseCliArgs(["my-app", "--storage", "s3", "--s3-endpoint", "ftp://x"]),
    ).toThrow("--s3-endpoint: expected an http(s) URL");
  });

  it("pełna konfiguracja S3 jest zachowana", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--storage=s3",
        "--s3-endpoint",
        "https://s3.example.com",
        "--s3-access-key-id",
        "AK",
        "--s3-secret-access-key=SK/+=",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      storage: "s3",
      s3Endpoint: "https://s3.example.com",
      s3AccessKeyId: "AK",
      s3SecretAccessKey: "SK/+=",
    });
  });

  it.each([
    [[]],
    [["--s3-access-key-id", "AK"]],
    [["--s3-secret-access-key", "SK"]],
  ])(
    "--yes z zewnętrznym endpointem bez obu kluczy (%j) jest odrzucone",
    (keys) => {
      expect(() =>
        parseCliArgs([
          "my-app",
          "--yes",
          "--storage",
          "s3",
          "--s3-endpoint",
          "https://s3.example.com",
          ...keys,
        ]),
      ).toThrow(
        "--storage s3 with --s3-endpoint needs --s3-access-key-id and --s3-secret-access-key (or drop --yes to be asked)",
      );
    },
  );

  it("bez --yes brakujące klucze zostaną zadane w pytaniach", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--storage",
        "s3",
        "--s3-endpoint",
        "https://s3.example.com",
      ]),
    ).toMatchObject({
      storage: "s3",
      s3Endpoint: "https://s3.example.com",
      s3AccessKeyId: null,
    });
  });

  it("--yes z lokalnym MinIO nie wymaga kluczy", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--yes",
        "--storage",
        "s3",
        "--s3-endpoint",
        "http://localhost:9000",
      ]),
    ).toMatchObject({ storage: "s3", s3Endpoint: "http://localhost:9000" });
  });

  it.each(["a b", 'a"b', "a#b", "a$b"])(
    "sekret S3 %j niebezpieczny w .env jest odrzucony",
    (value) => {
      expect(() =>
        parseCliArgs([
          "my-app",
          "--storage",
          "s3",
          "--s3-endpoint",
          "https://s3.example.com",
          "--s3-secret-access-key",
          value,
        ]),
      ).toThrow(/no spaces, quotes, backslashes, #, \$ or backticks/);
    },
  );
});

describe("parseCliArgs: --source i --gato-version", () => {
  it.each([
    [["my-app", "--gato-version", "0.1.0"]],
    [["my-app", "--gato-version=0.1.0"]],
    [["--gato-version", "0.1.0", "my-app"]],
  ])("%j ustawia gatoVersion", (argv) => {
    expect(parseCliArgs(argv)).toStrictEqual({
      ...DEFAULTS,
      gatoVersion: "0.1.0",
    });
  });

  it.each([
    [["my-app", "--gato-version", "v0.2.3"]],
    [["my-app", "--gato-version=v0.2.3"]],
  ])("%j obcina przedrostek v", (argv) => {
    expect(parseCliArgs(argv)).toMatchObject({ gatoVersion: "0.2.3" });
  });

  it.each(["1.2.3", "100.0.0", "10.20.300"])(
    "--gato-version %s jest zachowane",
    (value) => {
      expect(parseCliArgs(["my-app", "--gato-version", value])).toMatchObject({
        gatoVersion: value,
      });
    },
  );

  it.each(["1.0", "latest", "1.0.0-rc.1", "01.0.0", "1.0.0.1", "v1.0"])(
    "--gato-version %s nie jest x.y.z",
    (value) => {
      expect(() => parseCliArgs(["my-app", "--gato-version", value])).toThrow(
        `--gato-version: expected x.y.z, got "${value}"`,
      );
    },
  );

  it.each([
    [["my-app", "--gato-version"]],
    [["my-app", "--gato-version", "--yes"]],
    [["my-app", "--gato-version="]],
  ])("%j bez wartości --gato-version jest odrzucone", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(
      "--gato-version needs a value, e.g. --gato-version 0.1.0",
    );
  });

  it.each([
    [["my-app", "--source", "../gatojs"]],
    [["my-app", "--source=../gatojs"]],
    [["--source", "../gatojs", "my-app"]],
  ])("%j ustawia source", (argv) => {
    expect(parseCliArgs(argv)).toStrictEqual({
      ...DEFAULTS,
      source: "../gatojs",
    });
  });

  it.each([
    [["my-app", "--source"]],
    [["my-app", "--source="]],
    [["my-app", "--source", "--yes"]],
  ])("%j bez ścieżki --source jest odrzucone", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow("--source needs a path");
  });

  it.each([
    [["my-app", "--source", "../gatojs", "--gato-version", "0.1.0"]],
    [["my-app", "--gato-version=0.1.0", "--source=../gatojs"]],
  ])("%j: --source i --gato-version razem są odrzucone", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(
      "--source and --gato-version cannot be used together",
    );
  });

  it("--source podane dwa razy jest odrzucone", () => {
    expect(() =>
      parseCliArgs(["my-app", "--source", "../a", "--source", "../b"]),
    ).toThrow("--source given more than once");
  });

  it("--gato-version podane dwa razy jest odrzucone", () => {
    expect(() =>
      parseCliArgs([
        "my-app",
        "--gato-version",
        "0.1.0",
        "--gato-version=0.2.0",
      ]),
    ).toThrow("--gato-version given more than once");
  });
});

describe("parseCliArgs: wszystkie flagi razem", () => {
  it("każda flaga trafia do swojego pola", () => {
    expect(
      parseCliArgs([
        "--yes",
        "my-app",
        "--source",
        "../gatojs",
        "--modules",
        "uploads,api-keys",
        "--locales=pl",
        "--title",
        "Acme",
        "--admin-email=a@b.co",
        "--no-git",
        "--setup",
        "--cli-source",
        "/t/x.tgz",
        "--storage",
        "local",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      source: "../gatojs",
      modules: ["uploads", "api-keys"],
      locales: ["pl"],
      title: "Acme",
      adminEmail: "a@b.co",
      yes: true,
      setup: true,
      git: false,
      cliSource: "/t/x.tgz",
      storage: "local",
    });
  });
});

describe("parseCliArgs: mail", () => {
  it.each(["smtp", "resend", "ses", "console"])(
    "--mail-provider %s sets mailProvider",
    (value) => {
      expect(parseCliArgs(["my-app", "--mail-provider", value])).toStrictEqual({
        ...DEFAULTS,
        mailProvider: value,
      });
    },
  );

  it("accepts the --mail-provider=value form", () => {
    expect(parseCliArgs(["my-app", "--mail-provider=console"])).toMatchObject({
      mailProvider: "console",
    });
  });

  it.each(["sendgrid", "postmark", "SMTP", "SES", "smtp,resend"])(
    "--mail-provider %j is rejected",
    (value) => {
      expect(() => parseCliArgs(["my-app", "--mail-provider", value])).toThrow(
        "--mail-provider: use smtp, resend, ses or console",
      );
    },
  );

  it.each([
    ["--smtp-host", "relay.internal"],
    ["--smtp-port", "587"],
    ["--smtp-user", "app"],
    ["--smtp-pass", "pw"],
  ])("%s without --mail-provider smtp is rejected", (flag, value) => {
    const message = `${flag} needs --mail-provider smtp`;
    expect(() => parseCliArgs(["my-app", flag, value])).toThrow(message);
    expect(() =>
      parseCliArgs(["my-app", "--mail-provider", "resend", flag, value]),
    ).toThrow(message);
    expect(() =>
      parseCliArgs(["my-app", "--mail-provider", "console", flag, value]),
    ).toThrow(message);
  });

  it("--resend-api-key without --mail-provider resend is rejected", () => {
    const message = "--resend-api-key needs --mail-provider resend";
    expect(() => parseCliArgs(["my-app", "--resend-api-key", "re_x"])).toThrow(
      message,
    );
    expect(() =>
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "smtp",
        "--resend-api-key",
        "re_x",
      ]),
    ).toThrow(message);
    expect(() =>
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "console",
        "--resend-api-key",
        "re_x",
      ]),
    ).toThrow(message);
  });

  it.each(["70000", "0", "65536", "25.5", "abc", "587abc"])(
    "--smtp-port %j is not a port",
    (value) => {
      expect(() =>
        parseCliArgs([
          "my-app",
          "--mail-provider",
          "smtp",
          "--smtp-port",
          value,
        ]),
      ).toThrow("--smtp-port: expected a port 1-65535");
    },
  );

  it.each([
    ["1", 1],
    ["65535", 65535],
    ["587", 587],
    ["2525", 2525],
  ])("--smtp-port %s parses to the number %d", (value, expected) => {
    expect(
      parseCliArgs(["my-app", "--mail-provider", "smtp", "--smtp-port", value]),
    ).toMatchObject({
      smtpPort: expected,
    });
  });

  it("keeps the full SMTP relay configuration", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "smtp",
        "--smtp-host",
        "relay.internal",
        "--smtp-port=2525",
        "--smtp-user",
        "app",
        "--smtp-pass",
        "pw",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      mailProvider: "smtp",
      smtpHost: "relay.internal",
      smtpPort: 2525,
      smtpUser: "app",
      smtpPass: "pw",
    });
  });

  it("keeps the Resend key", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "resend",
        "--resend-api-key",
        "re_x",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      mailProvider: "resend",
      resendApiKey: "re_x",
    });
  });

  it("--yes --mail-provider resend without --resend-api-key is rejected", () => {
    expect(() =>
      parseCliArgs(["my-app", "--yes", "--mail-provider", "resend"]),
    ).toThrow(
      "--mail-provider resend needs --resend-api-key (or drop --yes to be asked)",
    );
  });

  it("--mail-provider resend without --yes leaves the key to the question", () => {
    expect(parseCliArgs(["my-app", "--mail-provider", "resend"])).toStrictEqual(
      {
        ...DEFAULTS,
        mailProvider: "resend",
      },
    );
  });

  it("--yes --mail-provider resend with a key is accepted", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--yes",
        "--mail-provider",
        "resend",
        "--resend-api-key",
        "re_x",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      yes: true,
      mailProvider: "resend",
      resendApiKey: "re_x",
    });
  });

  it("--yes --mail-provider smtp --smtp-user without --smtp-pass is rejected", () => {
    expect(() =>
      parseCliArgs([
        "my-app",
        "--yes",
        "--mail-provider",
        "smtp",
        "--smtp-user",
        "app",
      ]),
    ).toThrow("--smtp-user needs --smtp-pass (or drop --yes to be asked)");
  });

  it("--smtp-user without --smtp-pass and without --yes leaves the password to the question", () => {
    expect(
      parseCliArgs(["my-app", "--mail-provider", "smtp", "--smtp-user", "app"]),
    ).toStrictEqual({
      ...DEFAULTS,
      mailProvider: "smtp",
      smtpUser: "app",
    });
  });

  it("--yes with --smtp-user and --smtp-pass is accepted", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--yes",
        "--mail-provider",
        "smtp",
        "--smtp-user",
        "app",
        "--smtp-pass",
        "pw",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      yes: true,
      mailProvider: "smtp",
      smtpUser: "app",
      smtpPass: "pw",
    });
  });

  it.each([
    [["--yes"]],
    [["--yes", "--mail-provider", "smtp"]],
    [["--yes", "--mail-provider", "console"]],
  ])("%j needs no mail credentials", (flags) => {
    expect(() => parseCliArgs(["my-app", ...flags])).not.toThrow();
  });

  it.each([
    [
      "--smtp-host",
      "relay x",
      "--smtp-host: SMTP host: no spaces, quotes, backslashes, #, $ or backticks",
    ],
    [
      "--smtp-user",
      "app user",
      "--smtp-user: SMTP user: no spaces, quotes, backslashes, #, $ or backticks",
    ],
    [
      "--smtp-pass",
      "p w",
      "--smtp-pass: SMTP password: no spaces, quotes, backslashes, #, $ or backticks",
    ],
    [
      "--smtp-pass",
      "x\nMAIL_PROVIDER=console",
      "--smtp-pass: SMTP password: no spaces, quotes, backslashes, #, $ or backticks",
    ],
  ])(
    "%s %j unsafe in .env is rejected with the flag and its label",
    (flag, value, message) => {
      expect(() =>
        parseCliArgs(["my-app", "--mail-provider", "smtp", flag, value]),
      ).toThrow(new Error(message));
    },
  );

  it("--resend-api-key unsafe in .env is rejected with the flag and its label", () => {
    expect(() =>
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "resend",
        "--resend-api-key",
        "re x",
      ]),
    ).toThrow(
      new Error(
        "--resend-api-key: Resend API key: no spaces, quotes, backslashes, #, $ or backticks",
      ),
    );
  });
});

describe("USAGE", () => {
  it("describes every mail flag with its value", () => {
    for (const line of [
      "--mail-provider <smtp|resend|ses|console>",
      "--ses-region <region>",
      "--smtp-host <host>",
      "--smtp-port <port>",
      "--smtp-user <user>",
      "--smtp-pass <pass>",
      "--resend-api-key <key>",
    ]) {
      expect(USAGE).toContain(line);
    }
  });

  it("explains that without <dir> the directory is asked for, and --yes or no terminal need <dir>", () => {
    expect(USAGE.split("\n")).toContain(
      "Without <dir> it asks for the project directory (default my-gato-app); --yes and runs without a terminal need <dir>.",
    );
  });

  it("describes --storage as file storage for any module that stores files", () => {
    expect(USAGE).toContain(
      "file storage when a module that stores files is chosen",
    );
    expect(USAGE).not.toContain("when the uploads module is chosen");
  });

  it("opisuje polecenie i wszystkie flagi kreatora", () => {
    expect(USAGE).toContain("create-gato-app <dir>");
    for (const flag of [
      "--gato-version",
      "--modules",
      "--locales",
      "--default-locale",
      "--title",
      "--name",
      "--admin-email",
      "--yes",
      "--setup",
      "--skip-install",
      "--skip-docker",
      "--no-git",
      "--cli-source",
      "--storage",
      "--s3-endpoint",
      "--s3-access-key-id",
      "--s3-secret-access-key",
    ]) {
      expect(USAGE).toContain(flag);
    }
    expect(USAGE).toMatch(/--source(?!-)/);
  });

  it("opisuje token jako obejście limitów, nie dostęp do prywatnego repozytorium", () => {
    expect(USAGE.split("\n").at(-1)).toBe(
      "Optional: if GitHub rate-limits you, set GITHUB_TOKEN or GH_TOKEN, or run gh auth login.",
    );
    expect(USAGE).not.toContain("Rate limits:");
    expect(
      USAGE.split("\n").filter((line) => line.startsWith("Private repository")),
    ).toEqual([]);
  });
});

describe("parseCliArgs: wstrzyknięcia i flagi bez wartości", () => {
  it.each(["https://x y", "https://x\nA=1", "see https://x"])(
    "--s3-endpoint %j jest odrzucony",
    (value) => {
      expect(() =>
        parseCliArgs(["my-app", "--storage", "s3", "--s3-endpoint", value]),
      ).toThrow("--s3-endpoint: expected an http(s) URL");
    },
  );

  it("klucz dostępu S3 ze spacją jest odrzucony z etykietą", () => {
    expect(() =>
      parseCliArgs([
        "my-app",
        "--storage",
        "s3",
        "--s3-endpoint",
        "https://s3.example.com",
        "--s3-access-key-id",
        "a b",
      ]),
    ).toThrow(
      "--s3-access-key-id: S3 access key id: no spaces, quotes, backslashes, #, $ or backticks",
    );
  });

  it("--yes z zewnętrznym endpointem i oboma kluczami jest przyjęte", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--yes",
        "--storage",
        "s3",
        "--s3-endpoint",
        "https://s3.example.com",
        "--s3-access-key-id",
        "AK",
        "--s3-secret-access-key",
        "SK",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      yes: true,
      storage: "s3",
      s3Endpoint: "https://s3.example.com",
      s3AccessKeyId: "AK",
      s3SecretAccessKey: "SK",
    });
  });

  it("--yes=1 jest odrzucone, bo --yes nie ma wartości", () => {
    expect(() => parseCliArgs(["my-app", "--yes=1"])).toThrow(
      "--yes does not take a value",
    );
  });
});

const KIT_DEPRECATION = "--kit is deprecated; use --source";
const KIT_VERSION_DEPRECATION =
  "--kit-version is deprecated; use --gato-version";

function captureStderr(): { lines: () => string[]; restore: () => void } {
  const written: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array) => {
    written.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  return {
    lines: () =>
      written
        .join("")
        .split("\n")
        .filter((line) => line !== ""),
    restore: () => {
      process.stderr.write = original;
    },
  };
}

describe("parseCliArgs: deprecated --kit and --kit-version aliases", () => {
  it.each([
    [["my-app", "--kit", "x"]],
    [["my-app", "--kit=x"]],
    [["--kit", "x", "my-app"]],
  ])("%j parses as source and warns exactly once on stderr", (argv) => {
    const stderr = captureStderr();
    try {
      expect(parseCliArgs(argv)).toStrictEqual({ ...DEFAULTS, source: "x" });
    } finally {
      stderr.restore();
    }
    expect(stderr.lines()).toEqual([KIT_DEPRECATION]);
  });

  it.each([
    [["my-app", "--kit-version", "0.60.0"]],
    [["my-app", "--kit-version=0.60.0"]],
  ])("%j parses as gatoVersion and warns exactly once on stderr", (argv) => {
    const stderr = captureStderr();
    try {
      expect(parseCliArgs(argv)).toStrictEqual({
        ...DEFAULTS,
        gatoVersion: "0.60.0",
      });
    } finally {
      stderr.restore();
    }
    expect(stderr.lines()).toEqual([KIT_VERSION_DEPRECATION]);
  });

  it("warns once per deprecated flag when both aliases are used", () => {
    const stderr = captureStderr();
    try {
      expect(() =>
        parseCliArgs(["my-app", "--kit", "x", "--kit-version", "0.60.0"]),
      ).toThrow("--source and --gato-version cannot be used together");
    } finally {
      stderr.restore();
    }
    expect(
      stderr.lines().filter((line) => line === KIT_DEPRECATION),
    ).toHaveLength(1);
  });

  it.each([
    [["my-app", "--source", "x"]],
    [["my-app", "--gato-version", "0.60.0"]],
    [["my-app"]],
  ])("%j prints nothing to stderr", (argv) => {
    const stderr = captureStderr();
    try {
      parseCliArgs(argv);
    } finally {
      stderr.restore();
    }
    expect(stderr.lines()).toEqual([]);
  });

  it.each([
    [
      ["my-app", "--kit", "x", "--source", "y"],
      "--source given more than once",
    ],
    [["my-app", "--source", "y", "--kit=x"], "--source given more than once"],
    [
      ["my-app", "--kit-version", "0.60.0", "--gato-version", "0.61.0"],
      "--gato-version given more than once",
    ],
    [
      ["my-app", "--gato-version=0.60.0", "--kit-version=0.61.0"],
      "--gato-version given more than once",
    ],
    [["my-app", "--kit", "x", "--kit", "y"], "--source given more than once"],
  ])("%j is rejected as given twice", (argv, message) => {
    const stderr = captureStderr();
    try {
      expect(() => parseCliArgs(argv)).toThrow(message);
    } finally {
      stderr.restore();
    }
  });

  it("rejects a deprecated alias without a value with the new flag's message", () => {
    const stderr = captureStderr();
    try {
      expect(() => parseCliArgs(["my-app", "--kit"])).toThrow(
        "--source needs a path",
      );
      expect(() => parseCliArgs(["my-app", "--kit-version"])).toThrow(
        "--gato-version needs a value, e.g. --gato-version 0.1.0",
      );
    } finally {
      stderr.restore();
    }
  });
});

describe("USAGE: --modules", () => {
  it("says none or an empty value means core only and links the modules overview", () => {
    expect(USAGE.split("\n")).toContain(
      '  --modules <a,b|none>         GatoJS modules besides the core ("none" or "" = core only)',
    );
    expect(USAGE.split("\n")).toContain(
      "                               list: https://docs.gatojs.com/modules/overview",
    );
  });
});

describe("USAGE: GatoJS wording", () => {
  it("names the source section and the modules option in GatoJS terms", () => {
    expect(USAGE).toContain("GatoJS source:");
    expect(USAGE).toContain("GatoJS modules besides the core");
    expect(USAGE).not.toContain("Kit source:");
    expect(USAGE).not.toContain("kit modules besides the core");
  });

  it("documents --source and --gato-version and no longer documents the aliases", () => {
    expect(USAGE).toMatch(/^ {2}--source <path>/m);
    expect(USAGE).toMatch(/^ {2}--gato-version <x\.y\.z>/m);
    expect(USAGE).not.toMatch(/--kit(?![a-z])/);
    expect(USAGE).not.toContain("--kit-version");
  });
});

describe("parseCliArgs: ses", () => {
  it("keeps the SES region", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "ses",
        "--ses-region",
        "eu-west-1",
      ]),
    ).toStrictEqual({
      ...DEFAULTS,
      mailProvider: "ses",
      sesRegion: "eu-west-1",
    });
  });

  it("--yes --mail-provider ses with a region is accepted", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--yes",
        "--mail-provider",
        "ses",
        "--ses-region",
        "eu-west-1",
      ]),
    ).toMatchObject({ yes: true, mailProvider: "ses", sesRegion: "eu-west-1" });
  });

  it("--yes --mail-provider ses without --ses-region is rejected", () => {
    expect(() =>
      parseCliArgs(["my-app", "--yes", "--mail-provider", "ses"]),
    ).toThrow(
      "--mail-provider ses needs --ses-region (or drop --yes to be asked)",
    );
  });

  it("--mail-provider ses without --yes leaves the region to the question", () => {
    expect(parseCliArgs(["my-app", "--mail-provider", "ses"])).toStrictEqual({
      ...DEFAULTS,
      mailProvider: "ses",
    });
  });

  it.each([["smtp"], ["resend"], ["console"]])(
    "--ses-region with --mail-provider %s is rejected",
    (provider) => {
      expect(() =>
        parseCliArgs([
          "my-app",
          "--mail-provider",
          provider,
          "--ses-region",
          "eu-west-1",
        ]),
      ).toThrow("--ses-region needs --mail-provider ses");
    },
  );

  it("--ses-region without --mail-provider is rejected", () => {
    expect(() => parseCliArgs(["my-app", "--ses-region", "eu-west-1"])).toThrow(
      "--ses-region needs --mail-provider ses",
    );
  });

  it("an SES region unsafe in .env is rejected with the flag", () => {
    expect(() =>
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "ses",
        "--ses-region",
        "eu west",
      ]),
    ).toThrow(/^--ses-region: /);
  });

  it("an empty --ses-region is rejected", () => {
    expect(() =>
      parseCliArgs(["my-app", "--mail-provider", "ses", "--ses-region", ""]),
    ).toThrow("--ses-region needs a value");
  });

  it("--yes --mail-provider ses needs no AWS keys", () => {
    expect(
      parseCliArgs([
        "my-app",
        "--yes",
        "--mail-provider",
        "ses",
        "--ses-region",
        "us-east-1",
      ]),
    ).toMatchObject({ smtpUser: null, smtpPass: null, resendApiKey: null });
  });
});

describe("parseCliArgs: ses region label", () => {
  it("an unsafe --ses-region is rejected with the flag and the SES region label", () => {
    expect(() =>
      parseCliArgs([
        "my-app",
        "--mail-provider",
        "ses",
        "--ses-region",
        "eu west",
      ]),
    ).toThrow(
      "--ses-region: SES region: no spaces, quotes, backslashes, #, $ or backticks",
    );
  });
});

const DATABASE_URL_MESSAGE =
  "--database-url: expected a postgresql:// URL with a host and a database name";

describe("parseCliArgs: --database and --database-url", () => {
  it("--database own with --database-url keeps both", () => {
    expect(
      parseCliArgs([
        "app",
        "--database",
        "own",
        "--database-url",
        "postgresql://app_user@db.example.com:5433/app",
      ]),
    ).toMatchObject({
      target: "app",
      database: "own",
      databaseUrl: "postgresql://app_user@db.example.com:5433/app",
    });
  });

  it("--database-url alone implies an own database", () => {
    expect(
      parseCliArgs(["app", "--database-url", "postgresql://localhost/app"]),
    ).toMatchObject({
      database: "own",
      databaseUrl: "postgresql://localhost/app",
    });
  });

  it("--database own alone leaves the URL to the wizard", () => {
    expect(parseCliArgs(["app", "--database", "own"])).toMatchObject({
      database: "own",
      databaseUrl: null,
    });
  });

  it("--database docker sets docker without a URL", () => {
    expect(parseCliArgs(["app", "--database", "docker"])).toMatchObject({
      database: "docker",
      databaseUrl: null,
      docker: true,
    });
  });

  it("accepts the --database=value and --database-url=value forms", () => {
    expect(
      parseCliArgs([
        "app",
        "--database=own",
        "--database-url=postgresql://localhost/app",
      ]),
    ).toMatchObject({
      database: "own",
      databaseUrl: "postgresql://localhost/app",
    });
  });

  it.each([
    [
      [
        "app",
        "--database",
        "docker",
        "--database-url",
        "postgresql://localhost/app",
      ],
    ],
    [
      [
        "app",
        "--database-url",
        "postgresql://localhost/app",
        "--database",
        "docker",
      ],
    ],
  ])("%j is rejected because the URL needs an own database", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(
      "--database-url needs --database own",
    );
  });

  it.each(["mysql", "sqlite", "Docker", ""])(
    "--database %j is rejected",
    (value) => {
      expect(() => parseCliArgs(["app", "--database", value])).toThrow(
        "--database: use docker or own",
      );
    },
  );

  it.each([
    "http://x/app",
    "mysql://h/app",
    "postgresql://localhost:5432/",
    "postgresql:///app",
    "nonsense",
  ])("--database-url %j is rejected with the URL message", (value) => {
    expect(() => parseCliArgs(["app", "--database-url", value])).toThrow(
      DATABASE_URL_MESSAGE,
    );
  });

  it("an invalid --database-url is rejected also next to --database own", () => {
    expect(() =>
      parseCliArgs([
        "app",
        "--database",
        "own",
        "--database-url",
        "http://x/app",
      ]),
    ).toThrow(DATABASE_URL_MESSAGE);
  });

  it.each([
    [["app", "--database", "own", "--skip-docker", "--setup"]],
    [["app", "--setup", "--skip-docker", "--database", "own"]],
    [
      [
        "app",
        "--skip-docker",
        "--setup",
        "--database-url",
        "postgresql://localhost/app",
      ],
    ],
  ])("%j is valid: an own database needs no Docker for --setup", (argv) => {
    expect(parseCliArgs(argv)).toMatchObject({ setup: true, database: "own" });
  });

  it("--database own --setup without --skip-docker is valid", () => {
    expect(parseCliArgs(["app", "--database", "own", "--setup"])).toMatchObject(
      { setup: true, database: "own" },
    );
  });

  it.each([
    [["app", "--database", "own", "--setup", "--skip-install"]],
    [["app", "--database", "own", "--no-install", "--setup"]],
  ])(
    "%j is rejected: --setup with an own database still needs npm install",
    (argv) => {
      expect(() => parseCliArgs(argv)).toThrow(/^--setup needs npm install/);
    },
  );

  it("--database docker --skip-docker --setup is still contradictory", () => {
    expect(() =>
      parseCliArgs(["app", "--database", "docker", "--skip-docker", "--setup"]),
    ).toThrow(
      "--setup needs npm install and Docker; drop --skip-install/--skip-docker",
    );
  });

  it("--skip-docker alone keeps its meaning and sets no database", () => {
    expect(parseCliArgs(["my-app", "--skip-docker"])).toStrictEqual({
      ...DEFAULTS,
      docker: false,
      database: null,
      databaseUrl: null,
    });
  });
});

describe("USAGE: ports and --skip-docker", () => {
  it("names the port variables of the shell on one line", () => {
    expect(USAGE.split("\n").map((line) => line.trim())).toContain(
      "Ports: set DB_PORT, REDIS_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or PORT in the shell; they are saved in .env.",
    );
  });

  it("--skip-docker says that Docker is started later", () => {
    const start = USAGE.indexOf("  --skip-docker ");
    const entry = USAGE.slice(start, USAGE.indexOf("  --skip-install ", start));
    expect(entry).toMatch(/\blater\b/);
  });
});

describe("USAGE: --database and --setup", () => {
  it("documents --database with both continuation lines and --database-url with its default URL", () => {
    const lines = USAGE.split("\n");
    expect(lines).toContain(
      "  --database <docker|own>      PostgreSQL, mailpit and Redis in Docker (default), or your own",
    );
    expect(lines).toContain(
      "                               PostgreSQL without Docker (mail defaults to console)",
    );
    expect(lines).toContain(
      "  --database-url <url>         your PostgreSQL URL (implies --database own; default",
    );
    expect(lines).toContain(
      "                               postgresql://postgres:postgres@localhost:5432/<project_name>)",
    );
  });

  it("documents --setup with its continuation line", () => {
    const lines = USAGE.split("\n");
    expect(lines).toContain(
      "  --setup                      start Docker (unless --database own), migrate and create the admin",
    );
    expect(lines).toContain("                               without asking");
  });
});

describe("parseCliArgs: --database-url with characters that need percent-encoding", () => {
  it("rejects a $ in the password with the percent-encode message", () => {
    expect(() =>
      parseCliArgs(["app", "--database-url", "postgresql://us$er@h/app"]),
    ).toThrow(
      new Error(
        "--database-url: percent-encode special characters in the URL (for example $ as %24, # as %23)",
      ),
    );
  });

  it("accepts the percent-encoded password", () => {
    expect(
      parseCliArgs(["app", "--database-url", "postgresql://us%24er@h/app"]),
    ).toMatchObject({
      database: "own",
      databaseUrl: "postgresql://us%24er@h/app",
    });
  });
});

describe("parseCliArgs: --name", () => {
  it.each([
    [["my-app", "--name", "acme-portal"]],
    [["my-app", "--name=acme-portal"]],
    [["--name", "acme-portal", "my-app"]],
  ])("%j sets the name and keeps the directory", (argv) => {
    expect(parseCliArgs(argv)).toStrictEqual({
      ...DEFAULTS,
      name: "acme-portal",
    });
  });

  it.each([
    [["my-app", "--name"]],
    [["my-app", "--name="]],
    [["my-app", "--name", ""]],
    [["my-app", "--name", "--yes"]],
  ])("%j needs a value", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(new Error("--name needs a value"));
  });

  it("USAGE describes --name right after --title", () => {
    const lines = USAGE.split("\n");
    const title = lines.indexOf("  --title <text>               display name");
    expect(title).toBeGreaterThan(-1);
    expect(lines[title + 1]).toBe(
      "  --name <slug>                project name when it differs from the folder (package.json, Docker, database)",
    );
  });
});
