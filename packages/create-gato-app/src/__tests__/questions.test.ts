import { describe, expect, it } from "vitest";
import type { CreateCliArgs } from "../args.js";
import type { KitModule } from "../source-modules.js";
import {
  askProjectName,
  CancelledError,
  collectAnswers,
  displayName,
  LOCAL_MAILPIT_HOST,
  LOCAL_MINIO_ENDPOINT,
  LOCAL_MINIO_KEY,
} from "../questions.js";
import {
  rulePrompter,
  scriptedPrompter,
  silentPrompter,
  type PromptCall,
  type PromptRule,
  type ScriptedAnswer,
} from "./fake-prompter.js";

const M_MODULES = "Modules (optional: space to toggle, enter to confirm)";
const NONE_OPTION = {
  value: "",
  label: "None",
  hint: "add modules later in the project with: npx gato add <module>",
};
const M_LANGUAGES: string = expect.stringMatching(/^Languages/);
const M_OTHER_LOCALES: string = expect.stringMatching(/^Other language codes/);
const M_TITLE = "Display name";
const M_EMAIL = "First admin's email (empty to skip)";
const M_STORAGE = "File storage";
const M_ENDPOINT =
  "S3 endpoint (http://localhost:9000 = local MinIO started with Docker)";
const M_SETUP =
  "Start the database with Docker, run migrations and create the admin now?";

const TITLE_MESSAGE =
  "Title: use 1-60 characters without quotes, backslashes, <, >, $, backticks or control characters";
const EMAIL_MESSAGE = "Admin email: expected an address like admin@example.com";

const MODULES: KitModule[] = [
  { name: "api-keys", description: "API keys", requires: [] },
  { name: "demo", description: "Demo", requires: [] },
  { name: "needs-demo", description: "Needs demo", requires: ["demo"] },
  { name: "storage", description: "File storage", requires: [] },
  { name: "uploads", description: "Files", requires: ["storage"] },
];

const BASE: CreateCliArgs = {
  kind: "create",
  target: "acme-shop",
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
  database: "docker",
  databaseUrl: null,
};

function args(overrides: Partial<CreateCliArgs>): CreateCliArgs {
  return { ...BASE, ...overrides };
}

function ask(overrides: Partial<CreateCliArgs>, script: ScriptedAnswer[]) {
  const { prompter, calls } = scriptedPrompter(script);
  return {
    calls,
    answers: collectAnswers({
      args: args(overrides),
      slug: "acme-shop",
      modules: MODULES,
      shippedLocales: SHIPPED_LOCALES,
      prompter,
      dockerAvailable: true,
    }),
  };
}

function messages(calls: PromptCall[]): string[] {
  return calls.map((call) => call.input.message);
}

function callFor(calls: PromptCall[], message: string): PromptCall {
  const call = calls.find((candidate) => candidate.input.message === message);
  if (!call) throw new Error(`no prompt "${message}"`);
  return call;
}

function validatorOf(call: PromptCall): (value: string) => string | undefined {
  const validate = call.input.validate;
  if (!validate)
    throw new Error(`prompt "${call.input.message}" has no validate`);
  return validate;
}

const TAKE_DEFAULT = (input: { defaultValue?: string }) => input.defaultValue;

const M_MAIL: string = expect.any(String);
const ENGLISH_ONLY: ScriptedAnswer[] = [
  { method: "multiselect", answer: ["en"] },
  { method: "text", answer: "" },
];
const POLISH_ONLY: ScriptedAnswer[] = [
  { method: "multiselect", answer: ["pl"] },
  { method: "text", answer: "" },
];
const SHIPPED_LOCALES = ["en", "pl"];
const MAIL_CONSOLE: ScriptedAnswer = { method: "select", answer: "console" };
const MAILPIT = { provider: "smtp", localMailpit: true };

describe("displayName", () => {
  it.each([
    ["acme-shop", "Acme Shop"],
    ["my-app", "My App"],
    ["crm", "Crm"],
    ["a1-b2-c3", "A1 B2 C3"],
  ])("%s daje %s", (slug, expected) => {
    expect(displayName(slug)).toBe(expected);
  });
});

describe("collectAnswers z --yes", () => {
  it("bez innych flag przyjmuje wartości domyślne i o nic nie pyta", async () => {
    const { answers, calls } = ask({ yes: true }, []);
    await expect(answers).resolves.toStrictEqual({
      modules: [],
      locales: ["en"],
      defaultLocale: "en",
      title: "Acme Shop",
      adminEmail: null,
      storage: null,
      mail: MAILPIT,
      setup: true,
      database: { kind: "docker" },
      redisUrl: null,
    });
    expect(calls).toEqual([]);
  });

  it("z uploads przyjmuje lokalny magazyn plików", async () => {
    const { answers } = ask({ yes: true, modules: ["uploads"] }, []);
    await expect(answers).resolves.toMatchObject({
      modules: ["storage", "uploads"],
      storage: { provider: "local" },
    });
  });

  it("dokłada moduły wymagane przez wybrane", async () => {
    const { answers } = ask({ yes: true, modules: ["needs-demo"] }, []);
    await expect(answers).resolves.toMatchObject({
      modules: ["demo", "needs-demo"],
    });
  });

  it("nieznany moduł z flagi odrzuca z listą dostępnych", async () => {
    const { answers } = ask({ yes: true, modules: ["nope"] }, []);
    await expect(answers).rejects.toThrow(
      'Unknown module "nope". Available: api-keys, demo, needs-demo, storage, uploads.',
    );
  });

  it("--storage s3 bez endpointu oznacza lokalne MinIO z kluczami minioadmin", async () => {
    const { answers } = ask(
      { yes: true, modules: ["uploads"], storage: "s3" },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "http://localhost:9000",
        accessKeyId: "minioadmin",
        secretAccessKey: "minioadmin",
        localMinio: true,
      },
    });
    expect(LOCAL_MINIO_ENDPOINT).toBe("http://localhost:9000");
    expect(LOCAL_MINIO_KEY).toBe("minioadmin");
  });

  it("--storage s3 z zewnętrznym endpointem i kluczami zachowuje podane wartości", async () => {
    const { answers } = ask(
      {
        yes: true,
        modules: ["uploads"],
        storage: "s3",
        s3Endpoint: "https://s3.example.com",
        s3AccessKeyId: "AK",
        s3SecretAccessKey: "SK",
      },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "https://s3.example.com",
        accessKeyId: "AK",
        secretAccessKey: "SK",
        localMinio: false,
      },
    });
  });

  it("--storage s3 bez modułu uploads nie ustawia magazynu", async () => {
    const { answers } = ask(
      { yes: true, modules: ["api-keys"], storage: "s3" },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["api-keys"],
      storage: null,
    });
  });

  it("--storage s3 with --modules storage alone sets local MinIO storage", async () => {
    const { answers } = ask(
      { yes: true, modules: ["storage"], storage: "s3" },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["storage"],
      storage: {
        provider: "s3",
        endpoint: "http://localhost:9000",
        accessKeyId: "minioadmin",
        secretAccessKey: "minioadmin",
        localMinio: true,
      },
    });
  });

  it("--modules storage alone takes local storage by default", async () => {
    const { answers } = ask({ yes: true, modules: ["storage"] }, []);
    await expect(answers).resolves.toMatchObject({
      modules: ["storage"],
      storage: { provider: "local" },
    });
  });

  it("flagi tytułu, języków i e-maila mają pierwszeństwo przed wartościami domyślnymi", async () => {
    const { answers } = ask(
      { yes: true, title: "Sklep", locales: ["pl"], adminEmail: "a@b.co" },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      title: "Sklep",
      locales: ["pl"],
      adminEmail: "a@b.co",
    });
  });

  it.each([[{ install: false, docker: false }], [{ docker: false }]])(
    "%j wyłącza konfigurację środowiska",
    async (overrides) => {
      const { answers, calls } = ask({ yes: true, ...overrides }, []);
      await expect(answers).resolves.toMatchObject({ setup: false });
      expect(calls).toEqual([]);
    },
  );

  it("nie woła promptera nawet bez terminala", async () => {
    await expect(
      collectAnswers({
        args: args({ yes: true, modules: ["uploads"] }),
        slug: "acme-shop",
        modules: MODULES,
        shippedLocales: SHIPPED_LOCALES,
        prompter: silentPrompter,
        dockerAvailable: true,
      }),
    ).resolves.toMatchObject({ storage: { provider: "local" } });
  });
});

describe("collectAnswers interaktywnie", () => {
  const FULL_SCRIPT: ScriptedAnswer[] = [
    { method: "multiselect", answer: ["uploads"] },
    ...ENGLISH_ONLY,
    { method: "text", answer: TAKE_DEFAULT },
    { method: "text", answer: "" },
    { method: "select", answer: "local" },
    { method: "select", answer: "smtp" },
    { method: "text", answer: TAKE_DEFAULT },
    { method: "confirm", answer: true },
  ];

  it("asks modules, languages, other codes, name, email, storage, mail and setup in this order", async () => {
    const { answers, calls } = ask({}, FULL_SCRIPT);
    await expect(answers).resolves.toStrictEqual({
      modules: ["storage", "uploads"],
      locales: ["en"],
      defaultLocale: "en",
      title: "Acme Shop",
      adminEmail: null,
      storage: { provider: "local" },
      mail: MAILPIT,
      setup: true,
      database: { kind: "docker" },
      redisUrl: null,
    });
    expect(calls.map((call) => call.method)).toEqual([
      "multiselect",
      "multiselect",
      "text",
      "text",
      "text",
      "select",
      "select",
      "text",
      "confirm",
    ]);
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_TITLE,
      M_EMAIL,
      M_STORAGE,
      M_MAIL,
      M_MAIL,
      M_SETUP,
    ]);
    expect(calls[6]?.input.options?.map((option) => option.value)).toEqual([
      "smtp",
      "resend",
      "ses",
      "console",
    ]);
  });

  it("lista modułów zaczyna się od None, pokazuje każdy moduł z opisem i nic nie zaznacza", async () => {
    const { answers, calls } = ask({}, FULL_SCRIPT);
    await answers;
    const multiselect = callFor(calls, M_MODULES);
    expect(multiselect.input.options).toEqual([
      NONE_OPTION,
      { value: "api-keys", label: "api-keys", hint: "API keys" },
      { value: "demo", label: "demo", hint: "Demo" },
      { value: "needs-demo", label: "needs-demo", hint: "Needs demo" },
      { value: "storage", label: "storage", hint: "File storage" },
      { value: "uploads", label: "uploads", hint: "Files" },
    ]);
    expect(multiselect.input.initialValues).toEqual([]);
  });

  it("pytania mają domyślne wartości ze specyfikacji", async () => {
    const { answers, calls } = ask({}, FULL_SCRIPT);
    await answers;
    const languages = calls[1];
    expect(languages?.method).toBe("multiselect");
    expect(languages?.input.options?.map((option) => option.value)).toEqual([
      "en",
      "pl",
    ]);
    expect(languages?.input.initialValues).toEqual(["en"]);
    expect(calls[2]?.input.defaultValue).toBe("");
    expect(callFor(calls, M_TITLE).input.defaultValue).toBe("Acme Shop");
    expect(callFor(calls, M_EMAIL).input.defaultValue).toBe("");
    const storage = callFor(calls, M_STORAGE);
    expect(storage.input.initialValue).toBe("local");
    expect(storage.input.options?.map((option) => option.value)).toEqual([
      "local",
      "s3",
    ]);
    expect(callFor(calls, M_SETUP).input.initialValue).toBe(true);
  });

  const NO_STORAGE_QUESTION: ScriptedAnswer[] = [];
  const LOCAL_STORAGE: ScriptedAnswer[] = [
    { method: "select", answer: "local" },
  ];

  it.each([
    { chosen: [""], storage: NO_STORAGE_QUESTION, modules: [] },
    {
      chosen: ["", "uploads"],
      storage: LOCAL_STORAGE,
      modules: ["storage", "uploads"],
    },
    { chosen: [], storage: NO_STORAGE_QUESTION, modules: [] },
  ])(
    "module answer $chosen gives modules $modules",
    async ({ chosen, storage, modules }) => {
      const { answers } = ask({}, [
        { method: "multiselect", answer: chosen },
        ...ENGLISH_ONLY,
        { method: "text", answer: "Acme Shop" },
        { method: "text", answer: "" },
        ...storage,
        MAIL_CONSOLE,
        { method: "confirm", answer: true },
      ]);
      await expect(answers).resolves.toMatchObject({ modules });
    },
  );

  it("wybór modułu z wymaganiami dokłada wymagany moduł", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: ["needs-demo"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["demo", "needs-demo"],
      storage: null,
    });
  });

  it("bez uploads nie pyta o magazyn plików", async () => {
    const { answers, calls } = ask({}, [
      { method: "multiselect", answer: ["api-keys"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({
      storage: null,
      setup: false,
    });
    expect(messages(calls)).not.toContain(M_STORAGE);
  });

  it("asks the storage question when storage alone is chosen", async () => {
    const { answers, calls } = ask({}, [
      { method: "multiselect", answer: ["storage"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "local" },
      MAIL_CONSOLE,
      { method: "confirm", answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["storage"],
      storage: { provider: "local" },
    });
    expect(messages(calls)).toContain(M_STORAGE);
  });

  it("asks the storage question when uploads pulls storage in", async () => {
    const { answers, calls } = ask({ modules: ["uploads"] }, [
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "local" },
      MAIL_CONSOLE,
      { method: "confirm", answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["storage", "uploads"],
      storage: { provider: "local" },
    });
    expect(messages(calls)).toContain(M_STORAGE);
  });

  it("choosing only Polish gives pl as the only locale and the default", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: [] },
      ...POLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["pl"],
      defaultLocale: "pl",
    });
  });

  it("wpisany tytuł jest przycięty, a wpisany e-mail zachowany", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "  Sklep Acme  " },
      { method: "text", answer: "a@b.co" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      title: "Sklep Acme",
      adminEmail: "a@b.co",
    });
  });

  it("walidacja tytułu i e-maila zwraca komunikaty walidatorów", async () => {
    const { answers, calls } = ask({}, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await answers;
    const title = validatorOf(callFor(calls, M_TITLE));
    expect(title('A"B')).toBe(TITLE_MESSAGE);
    expect(title("Acme")).toBeUndefined();
    const email = validatorOf(callFor(calls, M_EMAIL));
    expect(email("")).toBeUndefined();
    expect(email("a@b.co")).toBeUndefined();
    expect(email("nope")).toBe(EMAIL_MESSAGE);
  });

  it("S3 z zewnętrznym endpointem pyta o klucz tekstem i o sekret hasłem", async () => {
    const { answers, calls } = ask({}, [
      { method: "multiselect", answer: ["uploads"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "s3" },
      { method: "text", answer: "https://s3.example.com" },
      { method: "text", answer: "AK" },
      { method: "password", answer: "SK" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "https://s3.example.com",
        accessKeyId: "AK",
        secretAccessKey: "SK",
        localMinio: false,
      },
    });
    expect(calls.map((call) => call.method)).toEqual([
      "multiselect",
      "multiselect",
      "text",
      "text",
      "text",
      "select",
      "text",
      "text",
      "password",
      "select",
      "confirm",
    ]);
    const endpoint = callFor(calls, M_ENDPOINT);
    expect(endpoint.input.defaultValue).toBe("http://localhost:9000");
    const endpointValidate = validatorOf(endpoint);
    expect(endpointValidate("ftp://x")).toEqual(expect.any(String));
    expect(endpointValidate("not a url")).toEqual(expect.any(String));
    expect(endpointValidate("https://s3.example.com")).toBeUndefined();
    expect(endpointValidate("http://localhost:9000")).toBeUndefined();
    for (const keyCall of [calls[7], calls[8]]) {
      if (!keyCall) throw new Error("missing key prompt");
      const validate = validatorOf(keyCall);
      expect(validate("AK/12+=")).toBeUndefined();
      expect(validate("a b")).toMatch(
        /: no spaces, quotes, backslashes, #, \$ or backticks$/,
      );
      expect(validate("a$b")).toMatch(
        /: no spaces, quotes, backslashes, #, \$ or backticks$/,
      );
      expect(validate("")).toMatch(/: required$/);
    }
  });

  it("S3 z endpointem lokalnego MinIO nie pyta o klucze", async () => {
    const { answers, calls } = ask({}, [
      { method: "multiselect", answer: ["uploads"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "s3" },
      { method: "text", answer: TAKE_DEFAULT },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "http://localhost:9000",
        accessKeyId: "minioadmin",
        secretAccessKey: "minioadmin",
        localMinio: true,
      },
    });
    expect(calls.map((call) => call.method)).not.toContain("password");
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_TITLE,
      M_EMAIL,
      M_STORAGE,
      M_ENDPOINT,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("anulowanie w prompterze odrzuca CancelledError", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: new CancelledError("cancelled") },
    ]);
    await expect(answers).rejects.toBeInstanceOf(CancelledError);
  });

  it("anulowanie w środku pytań też odrzuca CancelledError", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: new CancelledError("cancelled") },
    ]);
    await expect(answers).rejects.toBeInstanceOf(CancelledError);
  });
});

describe("collectAnswers: flagi pomijają swoje pytania", () => {
  it("--title pomija pytanie o nazwę", async () => {
    const { answers, calls } = ask({ title: "Sklep" }, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({ title: "Sklep" });
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_EMAIL,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it('--modules "" pomija wybór modułów i magazyn', async () => {
    const { answers, calls } = ask({ modules: [] }, [
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: [],
      storage: null,
    });
    expect(messages(calls)).toEqual([
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_TITLE,
      M_EMAIL,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("--modules z wymaganiami dokłada je także bez --yes", async () => {
    const { answers } = ask({ modules: ["needs-demo"] }, [
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["demo", "needs-demo"],
    });
  });

  it("--locales pl skips the language questions", async () => {
    const { answers, calls } = ask({ locales: ["pl"] }, [
      { method: "multiselect", answer: [] },
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["pl"],
      defaultLocale: "pl",
    });
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_TITLE,
      M_EMAIL,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("--locales pl,en --default-locale en skips the language questions", async () => {
    const { answers, calls } = ask(
      { locales: ["pl", "en"], defaultLocale: "en" },
      [
        { method: "multiselect", answer: [] },
        { method: "text", answer: "Acme Shop" },
        { method: "text", answer: "" },
        MAIL_CONSOLE,
        { method: "confirm", answer: true },
      ],
    );
    await expect(answers).resolves.toMatchObject({
      locales: ["pl", "en"],
      defaultLocale: "en",
    });
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_TITLE,
      M_EMAIL,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("--admin-email pomija pytanie o e-mail", async () => {
    const { answers, calls } = ask({ adminEmail: "a@b.co" }, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({ adminEmail: "a@b.co" });
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_TITLE,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("--storage local pomija wybór magazynu", async () => {
    const { answers, calls } = ask({ storage: "local" }, [
      { method: "multiselect", answer: ["uploads"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      storage: { provider: "local" },
    });
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_TITLE,
      M_EMAIL,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("--storage s3 z --s3-endpoint pyta tylko o brakujące klucze", async () => {
    const { answers, calls } = ask(
      {
        modules: ["uploads"],
        storage: "s3",
        s3Endpoint: "https://s3.example.com",
      },
      [
        ...ENGLISH_ONLY,
        { method: "text", answer: "Acme Shop" },
        { method: "text", answer: "" },
        { method: "text", answer: "AK" },
        { method: "password", answer: "SK" },
        MAIL_CONSOLE,
        { method: "confirm", answer: true },
      ],
    );
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "https://s3.example.com",
        accessKeyId: "AK",
        secretAccessKey: "SK",
        localMinio: false,
      },
    });
    expect(messages(calls)).not.toContain(M_STORAGE);
    expect(messages(calls)).not.toContain(M_ENDPOINT);
  });

  it.each([[{ install: false, docker: false }], [{ docker: false }]])(
    "%j daje setup false bez pytania o konfigurację",
    async (overrides) => {
      const { answers, calls } = ask(overrides, [
        { method: "multiselect", answer: [] },
        ...ENGLISH_ONLY,
        { method: "text", answer: "Acme Shop" },
        { method: "text", answer: "" },
        MAIL_CONSOLE,
      ]);
      await expect(answers).resolves.toMatchObject({ setup: false });
      expect(messages(calls)).not.toContain(M_SETUP);
    },
  );

  it("--setup daje setup true bez pytania o konfigurację", async () => {
    const { answers, calls } = ask({ setup: true }, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
    ]);
    await expect(answers).resolves.toMatchObject({ setup: true });
    expect(messages(calls)).not.toContain(M_SETUP);
  });

  it("odpowiedź nie na konfigurację daje setup false", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({ setup: false });
  });

  it("wszystkie flagi razem zostawiają tylko pytanie o konfigurację", async () => {
    const { answers, calls } = ask(
      {
        modules: ["uploads"],
        locales: ["pl"],
        title: "Sklep",
        adminEmail: "a@b.co",
        storage: "local",
        mailProvider: "console",
      },
      [{ method: "confirm", answer: true }],
    );
    await expect(answers).resolves.toStrictEqual({
      modules: ["storage", "uploads"],
      locales: ["pl"],
      defaultLocale: "pl",
      title: "Sklep",
      adminEmail: "a@b.co",
      storage: { provider: "local" },
      mail: { provider: "console" },
      setup: true,
      database: { kind: "docker" },
      redisUrl: null,
    });
    expect(messages(calls)).toEqual([M_SETUP]);
  });
});

describe("collectAnswers: przycinanie i puste odpowiedzi", () => {
  it("wpisany e-mail ze spacjami jest przycięty, a walidator przyjmuje spacje wokół", async () => {
    const { answers, calls } = ask({}, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: " a@b.co " },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({ adminEmail: "a@b.co" });
    const email = validatorOf(callFor(calls, M_EMAIL));
    expect(email("   ")).toBeUndefined();
    expect(email(" a@b.co ")).toBeUndefined();
  });

  it("e-mail ze samych spacji oznacza brak administratora", async () => {
    const { answers } = ask({}, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "   " },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({ adminEmail: null });
  });

  const S3_PREFIX: ScriptedAnswer[] = [
    { method: "multiselect", answer: ["uploads"] },
    ...ENGLISH_ONLY,
    { method: "text", answer: "Acme Shop" },
    { method: "text", answer: "" },
    { method: "select", answer: "s3" },
  ];

  it("walidator endpointu przyjmuje pusty napis i odrzuca doklejone ciągi", async () => {
    const { answers, calls } = ask({}, [
      ...S3_PREFIX,
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await answers;
    const endpoint = validatorOf(callFor(calls, M_ENDPOINT));
    expect(endpoint("")).toBeUndefined();
    expect(endpoint("   ")).toBeUndefined();
    expect(endpoint(" https://s3.example.com ")).toBeUndefined();
    for (const value of ["https://x y", "https://x\nA=1", "see https://x"]) {
      expect(endpoint(value)).toEqual(expect.any(String));
    }
  });

  it("wpisany endpoint ze spacjami jest przycięty, a klucz ma pustą wartość domyślną", async () => {
    const { answers, calls } = ask({}, [
      ...S3_PREFIX,
      { method: "text", answer: " https://s3.example.com " },
      { method: "text", answer: "AK" },
      { method: "password", answer: "SK" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "https://s3.example.com",
        localMinio: false,
      },
    });
    expect(calls[7]?.method).toBe("text");
    expect(calls[7]?.input.defaultValue).toBe("");
  });

  it("endpoint ze samych spacji oznacza lokalne MinIO bez pytań o klucze", async () => {
    const { answers, calls } = ask({}, [
      ...S3_PREFIX,
      { method: "text", answer: "   " },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      storage: {
        provider: "s3",
        endpoint: "http://localhost:9000",
        accessKeyId: "minioadmin",
        secretAccessKey: "minioadmin",
        localMinio: true,
      },
    });
    expect(calls.map((call) => call.method)).not.toContain("password");
  });

  it("kit bez modułów nie pyta o moduły", async () => {
    const { prompter, calls } = scriptedPrompter([
      ...ENGLISH_ONLY,
      { method: "text", answer: "Acme Shop" },
      { method: "text", answer: "" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(
      collectAnswers({
        args: args({}),
        slug: "acme-shop",
        modules: [],
        shippedLocales: SHIPPED_LOCALES,
        prompter,
        dockerAvailable: true,
      }),
    ).resolves.toMatchObject({ modules: [], storage: null });
    expect(messages(calls)).not.toContain(M_MODULES);
  });
});

const QUIET: Partial<CreateCliArgs> = {
  modules: [],
  locales: ["pl"],
  title: "Acme",
  adminEmail: "a@b.co",
  setup: true,
};

function mailSelect(calls: PromptCall[]): PromptCall {
  const call = calls.find(
    (candidate) =>
      candidate.method === "select" &&
      candidate.input.options?.some((option) => option.value === "resend"),
  );
  if (!call) throw new Error("no mail provider prompt");
  return call;
}

function textWithDefault(
  calls: PromptCall[],
  defaultValue: string,
): PromptCall {
  const call = calls.find(
    (candidate) =>
      candidate.method === "text" &&
      candidate.input.defaultValue === defaultValue,
  );
  if (!call) throw new Error(`no text prompt with default "${defaultValue}"`);
  return call;
}

function smtpUserCall(calls: PromptCall[]): PromptCall {
  const call = calls.find(
    (candidate) =>
      candidate.method === "text" &&
      candidate.input.message.startsWith("SMTP user"),
  );
  if (!call) throw new Error("no SMTP user prompt");
  expect(call.input.defaultValue).toBe("");
  return call;
}

async function mailOf(answers: Promise<{ mail: unknown }>): Promise<unknown> {
  return (await answers).mail;
}

describe("collectAnswers: mail with --yes", () => {
  it("the local mailpit host is 127.0.0.1", () => {
    expect(LOCAL_MAILPIT_HOST).toBe("127.0.0.1");
  });

  it("without mail flags takes local mailpit and asks nothing", async () => {
    const { answers, calls } = ask({ yes: true }, []);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(calls).toEqual([]);
  });

  it("does not call the prompter even without a terminal", async () => {
    await expect(
      collectAnswers({
        args: args({ yes: true }),
        slug: "acme-shop",
        modules: MODULES,
        shippedLocales: SHIPPED_LOCALES,
        prompter: silentPrompter,
        dockerAvailable: true,
      }),
    ).resolves.toMatchObject({
      mail: { provider: "smtp", localMailpit: true },
    });
  });

  it("--mail-provider console gives the console answer", async () => {
    const { answers, calls } = ask({ yes: true, mailProvider: "console" }, []);
    expect(await mailOf(answers)).toStrictEqual({ provider: "console" });
    expect(calls).toEqual([]);
  });

  it("--mail-provider resend with a key gives the resend answer", async () => {
    const { answers, calls } = ask(
      { yes: true, mailProvider: "resend", resendApiKey: "re_x" },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "resend",
      apiKey: "re_x",
    });
    expect(calls).toEqual([]);
  });

  it("--mail-provider smtp with a relay host defaults the port to 587 and has no credentials", async () => {
    const { answers, calls } = ask(
      { yes: true, mailProvider: "smtp", smtpHost: "relay.internal" },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "relay.internal",
      port: 587,
      user: null,
      pass: null,
    });
    expect(calls).toEqual([]);
  });

  it("--mail-provider smtp with every relay flag keeps them all", async () => {
    const { answers, calls } = ask(
      {
        yes: true,
        mailProvider: "smtp",
        smtpHost: "relay.internal",
        smtpPort: 2525,
        smtpUser: "app",
        smtpPass: "pw",
      },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "relay.internal",
      port: 2525,
      user: "app",
      pass: "pw",
    });
    expect(calls).toEqual([]);
  });

  it("--mail-provider smtp without a host means local mailpit", async () => {
    const { answers, calls } = ask({ yes: true, mailProvider: "smtp" }, []);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(calls).toEqual([]);
  });

  it("--smtp-host 127.0.0.1 means local mailpit", async () => {
    const { answers } = ask(
      { yes: true, mailProvider: "smtp", smtpHost: "127.0.0.1" },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
  });
});

describe("collectAnswers: mail asked interactively", () => {
  it("offers smtp, resend and console with smtp as the default", async () => {
    const { answers, calls } = ask(QUIET, [MAIL_CONSOLE]);
    await answers;
    const select = mailSelect(calls);
    expect(select.input.options?.map((option) => option.value)).toEqual([
      "smtp",
      "resend",
      "ses",
      "console",
    ]);
    expect(select.input.initialValue).toBe("smtp");
  });

  it("smtp with the default host is local mailpit and asks no port, user or password", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: TAKE_DEFAULT },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(calls.map((call) => call.method)).toEqual(["select", "text"]);
    expect(calls[1]?.input.defaultValue).toBe("127.0.0.1");
  });

  it("smtp with a typed 127.0.0.1 host is local mailpit", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "127.0.0.1" },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(calls).toHaveLength(2);
  });

  it("a relay host asks the port with default 587 and the user with an empty default", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: TAKE_DEFAULT },
      { method: "text", answer: TAKE_DEFAULT },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "relay.internal",
      port: 587,
      user: null,
      pass: null,
    });
    expect(calls.map((call) => call.method)).toEqual([
      "select",
      "text",
      "text",
      "text",
    ]);
    expect(calls[2]?.input.defaultValue).toBe("587");
    expect(calls[3]?.input.defaultValue).toBe("");
  });

  it("an empty user asks no password", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "2525" },
      { method: "text", answer: "" },
    ]);
    expect(await mailOf(answers)).toMatchObject({
      port: 2525,
      user: null,
      pass: null,
    });
    expect(calls.map((call) => call.method)).not.toContain("password");
  });

  it("a user asks the password and keeps both", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "app" },
      { method: "password", answer: "pw" },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "relay.internal",
      port: 587,
      user: "app",
      pass: "pw",
    });
    expect(calls.map((call) => call.method)).toEqual([
      "select",
      "text",
      "text",
      "text",
      "password",
    ]);
  });

  it("the port prompt rejects values outside 1-65535", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "" },
    ]);
    await answers;
    const port = validatorOf(textWithDefault(calls, "587"));
    for (const value of ["70000", "0", "65536", "abc", "25.5"]) {
      expect(port(value)).toEqual(expect.any(String));
    }
    for (const value of ["1", "2525", "65535", "", " 2525 "]) {
      expect(port(value)).toBeUndefined();
    }
    expect(port("70000")).toBe("SMTP port: expected a port 1-65535");
  });

  it("a port typed with spaces is trimmed", async () => {
    const { answers } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: " 2525 " },
      { method: "text", answer: "" },
    ]);
    expect(await mailOf(answers)).toMatchObject({ port: 2525 });
  });

  it("the host and user prompts accept empty input and reject values unsafe in .env", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "app" },
      { method: "password", answer: "pw" },
    ]);
    await answers;
    const host = validatorOf(textWithDefault(calls, "127.0.0.1"));
    const user = validatorOf(smtpUserCall(calls));
    for (const validate of [host, user]) {
      expect(validate("")).toBeUndefined();
      expect(validate("   ")).toBeUndefined();
      expect(validate("relay x")).toMatch(
        /: no spaces, quotes, backslashes, #, \$ or backticks$/,
      );
      expect(validate("a\nB=1")).toMatch(
        /: no spaces, quotes, backslashes, #, \$ or backticks$/,
      );
    }
  });

  it("the password prompt requires a value safe in .env", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "app" },
      { method: "password", answer: "pw" },
    ]);
    await answers;
    const password = validatorOf(callFor(calls, "SMTP password"));
    expect(password("")).toMatch(/: required$/);
    expect(password("p w")).toMatch(
      /: no spaces, quotes, backslashes, #, \$ or backticks$/,
    );
    expect(password("pw")).toBeUndefined();
  });

  it("the host and user prompts accept a safe value surrounded by spaces", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "app" },
      { method: "password", answer: "pw" },
    ]);
    await answers;
    const host = validatorOf(textWithDefault(calls, "127.0.0.1"));
    const user = validatorOf(smtpUserCall(calls));
    expect(host("  relay.internal  ")).toBeUndefined();
    expect(user("  app  ")).toBeUndefined();
  });

  it("the port prompt accepts only spaces and the answer falls back to 587", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "   " },
      { method: "text", answer: "" },
    ]);
    expect(await mailOf(answers)).toMatchObject({ port: 587 });
    const port = validatorOf(textWithDefault(calls, "587"));
    expect(port("   ")).toBeUndefined();
  });

  it("a host typed with spaces is trimmed", async () => {
    const { answers } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "  relay.internal  " },
      { method: "text", answer: "587" },
      { method: "text", answer: "" },
    ]);
    expect(await mailOf(answers)).toMatchObject({
      localMailpit: false,
      host: "relay.internal",
    });
  });

  it("127.0.0.1 typed with spaces is local mailpit and asks nothing more", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: " 127.0.0.1 " },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(calls).toHaveLength(2);
  });

  it("a user typed with spaces is trimmed and the password is asked", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "  app  " },
      { method: "password", answer: "pw" },
    ]);
    expect(await mailOf(answers)).toMatchObject({ user: "app", pass: "pw" });
    expect(calls.map((call) => call.method)).toContain("password");
  });

  it("a user of only spaces means no authentication and no password question", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "smtp" },
      { method: "text", answer: "relay.internal" },
      { method: "text", answer: "587" },
      { method: "text", answer: "   " },
    ]);
    expect(await mailOf(answers)).toMatchObject({ user: null, pass: null });
    expect(calls.map((call) => call.method)).not.toContain("password");
  });

  it("resend asks the key as a password and keeps it", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "resend" },
      { method: "password", answer: "re_x" },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "resend",
      apiKey: "re_x",
    });
    expect(calls.map((call) => call.method)).toEqual(["select", "password"]);
  });

  it("the resend key prompt rejects values unsafe in .env", async () => {
    const { answers, calls } = ask(QUIET, [
      { method: "select", answer: "resend" },
      { method: "password", answer: "re_x" },
    ]);
    await answers;
    const key = calls[1];
    if (!key) throw new Error("missing key prompt");
    const validate = validatorOf(key);
    expect(validate("re_x")).toBeUndefined();
    expect(validate("")).toMatch(/: required$/);
    expect(validate("re x")).toMatch(
      /: no spaces, quotes, backslashes, #, \$ or backticks$/,
    );
    expect(validate("re\nMAIL_PROVIDER=x")).toMatch(
      /: no spaces, quotes, backslashes, #, \$ or backticks$/,
    );
    expect(validate("re$x")).toMatch(
      /: no spaces, quotes, backslashes, #, \$ or backticks$/,
    );
  });

  it("console asks nothing more", async () => {
    const { answers, calls } = ask(QUIET, [MAIL_CONSOLE]);
    expect(await mailOf(answers)).toStrictEqual({ provider: "console" });
    expect(calls.map((call) => call.method)).toEqual(["select"]);
  });

  it("mail is asked even when Docker is skipped", async () => {
    const { answers, calls } = ask({ ...QUIET, setup: false, docker: false }, [
      MAIL_CONSOLE,
    ]);
    expect(await mailOf(answers)).toStrictEqual({ provider: "console" });
    expect(calls).toHaveLength(1);
  });
});

describe("collectAnswers: mail flags skip their questions", () => {
  it("--mail-provider console asks no mail question", async () => {
    const { answers, calls } = ask({ ...QUIET, mailProvider: "console" }, []);
    expect(await mailOf(answers)).toStrictEqual({ provider: "console" });
    expect(calls).toEqual([]);
  });

  it("--mail-provider smtp asks the host but not the provider", async () => {
    const { answers, calls } = ask({ ...QUIET, mailProvider: "smtp" }, [
      { method: "text", answer: TAKE_DEFAULT },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(calls.map((call) => call.method)).toEqual(["text"]);
  });

  it("--smtp-host and --smtp-port leave only the user question", async () => {
    const { answers, calls } = ask(
      {
        ...QUIET,
        mailProvider: "smtp",
        smtpHost: "relay.internal",
        smtpPort: 2525,
      },
      [{ method: "text", answer: "" }],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "relay.internal",
      port: 2525,
      user: null,
      pass: null,
    });
    expect(calls.map((call) => call.method)).toEqual(["text"]);
    expect(calls[0]?.input.defaultValue).toBe("");
  });

  it("--smtp-user without --smtp-pass asks only the port and the password", async () => {
    const { answers, calls } = ask(
      {
        ...QUIET,
        mailProvider: "smtp",
        smtpHost: "relay.internal",
        smtpUser: "app",
      },
      [
        { method: "text", answer: TAKE_DEFAULT },
        { method: "password", answer: "pw" },
      ],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "relay.internal",
      port: 587,
      user: "app",
      pass: "pw",
    });
    expect(calls.map((call) => call.method)).toEqual(["text", "password"]);
  });

  it("--mail-provider resend without a key asks only the key", async () => {
    const { answers, calls } = ask({ ...QUIET, mailProvider: "resend" }, [
      { method: "password", answer: "re_y" },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "resend",
      apiKey: "re_y",
    });
    expect(calls.map((call) => call.method)).toEqual(["password"]);
  });

  it("--mail-provider resend with a key asks nothing", async () => {
    const { answers, calls } = ask(
      { ...QUIET, mailProvider: "resend", resendApiKey: "re_x" },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "resend",
      apiKey: "re_x",
    });
    expect(calls).toEqual([]);
  });
});

function callMatching(calls: PromptCall[], pattern: RegExp): PromptCall {
  const call = calls.find((candidate) => pattern.test(candidate.input.message));
  if (!call) throw new Error(`no prompt matching ${pattern}`);
  return call;
}

const AFTER_LOCALES: ScriptedAnswer[] = [
  { method: "text", answer: "Acme Shop" },
  { method: "text", answer: "" },
  MAIL_CONSOLE,
  { method: "confirm", answer: true },
];

describe("collectAnswers: languages and the default language", () => {
  it("--yes with --locales de,en and no default makes the first locale the default", async () => {
    const { answers } = ask({ yes: true, locales: ["de", "en"] }, []);
    await expect(answers).resolves.toMatchObject({
      locales: ["de", "en"],
      defaultLocale: "de",
    });
  });

  it("--yes with --locales pl,en --default-locale en keeps en", async () => {
    const { answers } = ask(
      { yes: true, locales: ["pl", "en"], defaultLocale: "en" },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      locales: ["pl", "en"],
      defaultLocale: "en",
    });
  });

  it("--yes with --default-locale pl and no --locales is rejected against the English-only default", async () => {
    const { answers } = ask({ yes: true, defaultLocale: "pl" }, []);
    await expect(answers).rejects.toThrow(
      'default locale "pl" is not in locales: en',
    );
  });

  it("the language list comes from the shipped locales with en preselected", async () => {
    const { prompter, calls } = scriptedPrompter([
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      ...AFTER_LOCALES,
    ]);
    await collectAnswers({
      args: args({}),
      slug: "acme-shop",
      modules: MODULES,
      shippedLocales: ["de", "en", "pl"],
      prompter,
      dockerAvailable: true,
    });
    const languages = callMatching(calls, /^Languages/);
    expect(languages.method).toBe("multiselect");
    expect(languages.input.options?.map((option) => option.value)).toEqual([
      "de",
      "en",
      "pl",
    ]);
    expect(languages.input.initialValues).toEqual(["en"]);
  });

  it("languages en and pl, other cs and default pl give en, pl, cs with default pl", async () => {
    const { answers, calls } = ask({ modules: [] }, [
      { method: "multiselect", answer: ["en", "pl"] },
      { method: "text", answer: "cs" },
      { method: "select", answer: "pl" },
      ...AFTER_LOCALES,
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["en", "pl", "cs"],
      defaultLocale: "pl",
    });
    const question = callMatching(calls, /^Default language/);
    expect(question.method).toBe("select");
    expect(question.input.options?.map((option) => option.value)).toEqual([
      "en",
      "pl",
      "cs",
    ]);
  });

  it("asks the default language right after the other codes and before the name", async () => {
    const { answers, calls } = ask({ modules: [] }, [
      { method: "multiselect", answer: ["en", "pl"] },
      { method: "text", answer: "" },
      { method: "select", answer: "en" },
      ...AFTER_LOCALES,
    ]);
    await answers;
    expect(messages(calls)).toEqual([
      M_LANGUAGES,
      M_OTHER_LOCALES,
      expect.stringMatching(/^Default language/),
      M_TITLE,
      M_EMAIL,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("one chosen language asks no default question and becomes the default", async () => {
    const { answers, calls } = ask({ modules: [] }, [
      ...POLISH_ONLY,
      ...AFTER_LOCALES,
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["pl"],
      defaultLocale: "pl",
    });
    expect(
      messages(calls).some((message) => /^Default language/.test(message)),
    ).toBe(false);
  });

  it("no shipped language and one other code make that code the only locale and the default", async () => {
    const { answers } = ask({ modules: [] }, [
      { method: "multiselect", answer: [] },
      { method: "text", answer: "de" },
      ...AFTER_LOCALES,
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["de"],
      defaultLocale: "de",
    });
  });

  it("other codes are trimmed and appended after the chosen languages", async () => {
    const { answers } = ask({ modules: [] }, [
      { method: "multiselect", answer: ["en"] },
      { method: "text", answer: " de , pt-BR " },
      { method: "select", answer: "en" },
      ...AFTER_LOCALES,
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["en", "de", "pt-BR"],
      defaultLocale: "en",
    });
  });

  it("--default-locale given skips the default question", async () => {
    const { answers, calls } = ask({ modules: [], defaultLocale: "pl" }, [
      { method: "multiselect", answer: ["en", "pl"] },
      { method: "text", answer: "" },
      ...AFTER_LOCALES,
    ]);
    await expect(answers).resolves.toMatchObject({
      locales: ["en", "pl"],
      defaultLocale: "pl",
    });
    expect(
      messages(calls).some((message) => /^Default language/.test(message)),
    ).toBe(false);
  });

  it("the other codes validator accepts empty and valid lists and names the canonical form of a typo", async () => {
    const { answers, calls } = ask({ modules: [] }, [
      ...ENGLISH_ONLY,
      ...AFTER_LOCALES,
    ]);
    await answers;
    const validate = validatorOf(callMatching(calls, /^Other language codes/));
    expect(validate("")).toBeUndefined();
    expect(validate("de, pt-BR,es-419")).toBeUndefined();
    expect(validate("en_us")).toEqual(
      expect.stringContaining('invalid locale "en_us": use "en-US"'),
    );
    expect(validate("de,EN")).toEqual(
      expect.stringContaining('invalid locale "EN": use "en"'),
    );
  });

  it("the other codes validator rejects a code already chosen in the list", async () => {
    const { answers, calls } = ask({ modules: [] }, [
      ...ENGLISH_ONLY,
      ...AFTER_LOCALES,
    ]);
    await answers;
    const validate = validatorOf(callMatching(calls, /^Other language codes/));
    expect(validate("en")).toEqual(expect.any(String));
    expect(validate("de,de")).toEqual(expect.any(String));
  });

  it("cancelling the default question rejects with CancelledError", async () => {
    const { answers } = ask({ modules: [] }, [
      { method: "multiselect", answer: ["en", "pl"] },
      { method: "text", answer: "" },
      { method: "select", answer: new CancelledError("cancelled") },
    ]);
    await expect(answers).rejects.toBeInstanceOf(CancelledError);
  });

  it("no shipped language and empty other codes pass the validator, then collectAnswers rejects empty locales", async () => {
    const { answers, calls } = ask({ modules: [] }, [
      { method: "multiselect", answer: [] },
      { method: "text", answer: "" },
    ]);
    await expect(answers).rejects.toThrow(
      new Error("locales must not be empty"),
    );
    const validate = validatorOf(callMatching(calls, /^Other language codes/));
    expect(validate("")).toBeUndefined();
  });

  it("without en among the shipped locales nothing is preselected", async () => {
    const { prompter, calls } = scriptedPrompter([
      ...POLISH_ONLY,
      ...AFTER_LOCALES,
    ]);
    await collectAnswers({
      args: args({ modules: [] }),
      slug: "acme-shop",
      modules: MODULES,
      shippedLocales: ["pl"],
      prompter,
      dockerAvailable: true,
    });
    expect(callMatching(calls, /^Languages/).input.initialValues).toEqual([]);
  });
});

const WITH_MAIL_MODULES: KitModule[] = [
  ...MODULES,
  { name: "jobs", description: "Jobs", requires: [] },
  { name: "mail-resend", description: "Resend", requires: [] },
  { name: "mail-ses", description: "SES", requires: [] },
];

function askWith(
  modules: KitModule[],
  overrides: Partial<CreateCliArgs>,
  script: ScriptedAnswer[],
) {
  const { prompter, calls } = scriptedPrompter(script);
  return {
    calls,
    answers: collectAnswers({
      args: args(overrides),
      slug: "acme-shop",
      modules,
      shippedLocales: SHIPPED_LOCALES,
      prompter,
      dockerAvailable: true,
    }),
  };
}

describe("collectAnswers: mail providers add their modules", () => {
  it("--yes resend with --modules jobs ends with jobs and mail-resend", async () => {
    const { answers } = askWith(
      WITH_MAIL_MODULES,
      {
        yes: true,
        modules: ["jobs"],
        mailProvider: "resend",
        resendApiKey: "re_1",
      },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["jobs", "mail-resend"],
      mail: { provider: "resend", apiKey: "re_1" },
    });
  });

  it("--yes ses adds mail-ses and keeps the region", async () => {
    const { answers, calls } = askWith(
      WITH_MAIL_MODULES,
      {
        yes: true,
        mailProvider: "ses",
        sesRegion: "eu-west-1",
      },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["mail-ses"],
      mail: { provider: "ses", region: "eu-west-1" },
    });
    expect(calls).toEqual([]);
  });

  it.each(["smtp", "console"] as const)(
    "--yes %s adds no mail module",
    async (mailProvider) => {
      const { answers } = askWith(
        WITH_MAIL_MODULES,
        {
          yes: true,
          modules: ["jobs"],
          mailProvider,
        },
        [],
      );
      await expect(answers).resolves.toMatchObject({ modules: ["jobs"] });
    },
  );

  it("an old source without mail-resend keeps modules unchanged for resend", async () => {
    const { answers } = askWith(
      MODULES,
      {
        yes: true,
        modules: ["demo"],
        mailProvider: "resend",
        resendApiKey: "re_1",
      },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["demo"],
      mail: { provider: "resend", apiKey: "re_1" },
    });
  });

  it("an old source without mail-ses rejects ses", async () => {
    const { answers } = askWith(
      MODULES,
      {
        yes: true,
        mailProvider: "ses",
        sesRegion: "eu-west-1",
      },
      [],
    );
    await expect(answers).rejects.toThrow(
      "--mail-provider ses needs GatoJS with the mail-ses module",
    );
  });

  it("choosing resend interactively adds mail-resend after the chosen modules", async () => {
    const { answers } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: ["jobs"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "resend" },
      { method: "password", answer: "re_9" },
      { method: "confirm", answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["jobs", "mail-resend"],
      mail: { provider: "resend", apiKey: "re_9" },
    });
  });

  it("choosing ses interactively asks the region, defaulting to us-east-1, and adds mail-ses", async () => {
    const { answers, calls } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "ses" },
      { method: "text", answer: "eu-central-1" },
      { method: "confirm", answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["mail-ses"],
      mail: { provider: "ses", region: "eu-central-1" },
    });
    const region = callFor(calls, "SES region");
    expect(region.method).toBe("text");
    expect(region.input.defaultValue).toBe("us-east-1");
  });

  it("--ses-region skips the region question", async () => {
    const { answers, calls } = askWith(
      WITH_MAIL_MODULES,
      { yes: false, mailProvider: "ses", sesRegion: "ap-south-1" },
      [
        { method: "multiselect", answer: [] },
        ...ENGLISH_ONLY,
        { method: "text", answer: "Shop" },
        { method: "text", answer: "" },
        { method: "confirm", answer: false },
      ],
    );
    await expect(answers).resolves.toMatchObject({
      mail: { provider: "ses", region: "ap-south-1" },
    });
    expect(messages(calls)).not.toContain("SES region");
  });

  it("the SES region prompt rejects values unsafe in .env", async () => {
    const { answers, calls } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "ses" },
      { method: "text", answer: "eu-west-1" },
      { method: "confirm", answer: false },
    ]);
    await answers;
    const validate = validatorOf(callFor(calls, "SES region"));
    expect(validate("eu-west-1")).toBeUndefined();
    expect(validate("eu west")).toEqual(expect.any(String));
  });

  it("the interactive ses choice on an old source rejects", async () => {
    const { answers } = askWith(MODULES, { yes: false }, [
      { method: "multiselect", answer: [] },
      ...ENGLISH_ONLY,
      { method: "text", answer: "Shop" },
      { method: "text", answer: "" },
      { method: "select", answer: "ses" },
      { method: "text", answer: "eu-west-1" },
      { method: "confirm", answer: false },
    ]);
    await expect(answers).rejects.toThrow(
      "--mail-provider ses needs GatoJS with the mail-ses module",
    );
  });
});

describe("collectAnswers: ses region and module de-duplication", () => {
  const TAIL: ScriptedAnswer[] = [{ method: "confirm", answer: false }];
  const HEAD: ScriptedAnswer[] = [
    ...ENGLISH_ONLY,
    { method: "text", answer: "Shop" },
    { method: "text", answer: "" },
  ];

  it("the interactive SES region validator returns the labelled message", async () => {
    const { answers, calls } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: [] },
      ...HEAD,
      { method: "select", answer: "ses" },
      { method: "text", answer: "eu-west-1" },
      ...TAIL,
    ]);
    await answers;
    const validate = validatorOf(callFor(calls, "SES region"));
    expect(validate("eu west")).toBe(
      "SES region: no spaces, quotes, backslashes, #, $ or backticks",
    );
    expect(validate("   ")).toBeUndefined();
  });

  it("an interactive region answer is trimmed", async () => {
    const { answers } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: [] },
      ...HEAD,
      { method: "select", answer: "ses" },
      { method: "text", answer: "  eu-west-1 " },
      ...TAIL,
    ]);
    await expect(answers).resolves.toMatchObject({
      mail: { provider: "ses", region: "eu-west-1" },
    });
  });

  it("a blank interactive region answer falls back to us-east-1", async () => {
    const { answers } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: [] },
      ...HEAD,
      { method: "select", answer: "ses" },
      { method: "text", answer: "  " },
      ...TAIL,
    ]);
    await expect(answers).resolves.toMatchObject({
      mail: { provider: "ses", region: "us-east-1" },
    });
  });

  it("mail-resend picked in the list and resend chosen appears once", async () => {
    const { answers } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: ["mail-resend"] },
      ...HEAD,
      { method: "select", answer: "resend" },
      { method: "password", answer: "re_1" },
      ...TAIL,
    ]);
    await expect(answers).resolves.toMatchObject({
      modules: ["mail-resend"],
    });
  });

  it("mail-ses picked in the list and ses chosen appears once", async () => {
    const { answers } = askWith(WITH_MAIL_MODULES, { yes: false }, [
      { method: "multiselect", answer: ["mail-ses"] },
      ...HEAD,
      { method: "select", answer: "ses" },
      { method: "text", answer: "eu-west-1" },
      ...TAIL,
    ]);
    await expect(answers).resolves.toMatchObject({ modules: ["mail-ses"] });
  });

  it("--modules mail-ses with --mail-provider ses lists mail-ses once", async () => {
    const { answers } = askWith(
      WITH_MAIL_MODULES,
      {
        yes: true,
        modules: ["mail-ses"],
        mailProvider: "ses",
        sesRegion: "eu-west-1",
      },
      [],
    );
    await expect(answers).resolves.toMatchObject({ modules: ["mail-ses"] });
  });
});

const M_DATABASE = "Database";
const M_DATABASE_URL = "PostgreSQL URL";
const M_OWN_SETUP = "Run migrations and create the admin now?";
const M_REDIS = "Redis URL (the jobs worker needs Redis)";
const M_SEND_MAIL = /send mail/;
const DATABASE_URL_MESSAGE =
  "expected a postgresql:// URL with a host and a database name";
const MY_APP_DEFAULT_URL =
  "postgresql://postgres:postgres@localhost:5432/my_app";
const ACME_DEFAULT_URL =
  "postgresql://postgres:postgres@localhost:5432/acme_shop";
const OWN_URL = "postgresql://app_user@db.example.com:5433/app";

const DATABASE_QUIET: Partial<CreateCliArgs> = {
  ...QUIET,
  setup: false,
  database: null,
};

const CHOOSE_OWN: PromptRule = {
  method: "select",
  message: M_DATABASE,
  answer: "own",
};
const CHOOSE_DOCKER: PromptRule = {
  method: "select",
  message: M_DATABASE,
  answer: "docker",
};
const EMPTY_URL: PromptRule = {
  method: "text",
  message: M_DATABASE_URL,
  answer: "",
};
const MAIL_CONSOLE_RULE: PromptRule = {
  method: "select",
  message: M_SEND_MAIL,
  answer: "console",
};
const OWN_SETUP_YES: PromptRule = {
  method: "confirm",
  message: M_OWN_SETUP,
  answer: true,
};

function askByRules(
  overrides: Partial<CreateCliArgs>,
  rules: PromptRule[],
  options: {
    slug?: string;
    modules?: KitModule[];
    dockerAvailable?: boolean;
  } = {},
) {
  const { prompter, calls } = rulePrompter(rules);
  return {
    calls,
    answers: collectAnswers({
      args: args(overrides),
      slug: options.slug ?? "acme-shop",
      modules: options.modules ?? MODULES,
      shippedLocales: SHIPPED_LOCALES,
      prompter,
      dockerAvailable: options.dockerAvailable ?? true,
    }),
  };
}

function promptFor(calls: PromptCall[], message: string): PromptCall {
  const call = calls.find((candidate) => candidate.input.message === message);
  if (!call) throw new Error(`no prompt "${message}"`);
  return call;
}

function mailSelectOf(calls: PromptCall[]): PromptCall {
  const call = calls.find(
    (candidate) =>
      candidate.method === "select" &&
      M_SEND_MAIL.test(candidate.input.message),
  );
  if (!call) throw new Error("no mail provider prompt");
  return call;
}

describe("collectAnswers: the database question", () => {
  it("offers docker (recommended) and own PostgreSQL, with docker as the initial value", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_DOCKER,
      MAIL_CONSOLE_RULE,
      { method: "confirm", message: M_SETUP, answer: true },
    ]);
    await answers;
    const select = promptFor(calls, M_DATABASE);
    expect(select.method).toBe("select");
    expect(select.input.initialValue).toBe("docker");
    expect(select.input.options?.map((option) => option.value)).toEqual([
      "docker",
      "own",
    ]);
    const [docker, own] = select.input.options ?? [];
    expect([docker?.label, docker?.hint]).toContain(
      "PostgreSQL, mailpit and Redis in containers (recommended)",
    );
    expect([own?.label, own?.hint]).toContain("my own PostgreSQL, no Docker");
  });

  it("is asked right before the mail question", async () => {
    const { answers, calls } = ask({ setup: false, database: null }, [
      { method: "multiselect", answer: ["uploads"] },
      ...ENGLISH_ONLY,
      { method: "text", answer: TAKE_DEFAULT },
      { method: "text", answer: "" },
      { method: "select", answer: "local" },
      { method: "select", answer: "docker" },
      MAIL_CONSOLE,
      { method: "confirm", answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
      mail: { provider: "console" },
      setup: true,
    });
    expect(messages(calls)).toEqual([
      M_MODULES,
      M_LANGUAGES,
      M_OTHER_LOCALES,
      M_TITLE,
      M_EMAIL,
      M_STORAGE,
      M_DATABASE,
      M_MAIL,
      M_SETUP,
    ]);
  });

  it("docker gives the docker answer, asks no URL and keeps smtp as the mail default", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_DOCKER,
      MAIL_CONSOLE_RULE,
      { method: "confirm", message: M_SETUP, answer: true },
    ]);
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
      redisUrl: null,
    });
    expect(messages(calls)).not.toContain(M_DATABASE_URL);
    expect(mailSelectOf(calls).input.initialValue).toBe("smtp");
  });

  it("own with the URL left empty takes the default URL built from the slug and makes console the mail default", async () => {
    const { answers, calls } = askByRules(
      DATABASE_QUIET,
      [CHOOSE_OWN, EMPTY_URL, MAIL_CONSOLE_RULE, OWN_SETUP_YES],
      { slug: "my-app" },
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: MY_APP_DEFAULT_URL },
    });
    expect(promptFor(calls, M_DATABASE_URL).input.defaultValue).toBe(
      MY_APP_DEFAULT_URL,
    );
    expect(mailSelectOf(calls).input.initialValue).toBe("console");
  });

  it("own keeps a typed URL", async () => {
    const { answers } = askByRules(DATABASE_QUIET, [
      CHOOSE_OWN,
      { method: "text", message: M_DATABASE_URL, answer: OWN_URL },
      MAIL_CONSOLE_RULE,
      OWN_SETUP_YES,
    ]);
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: OWN_URL },
    });
  });

  it("the URL prompt accepts empty input and valid URLs and rejects others with the URL message", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_OWN,
      EMPTY_URL,
      MAIL_CONSOLE_RULE,
      OWN_SETUP_YES,
    ]);
    await answers;
    const validate = validatorOf(promptFor(calls, M_DATABASE_URL));
    expect(validate("")).toBeUndefined();
    expect(validate("postgresql://localhost:5432/app")).toBeUndefined();
    expect(validate("postgres://u@h/app")).toBeUndefined();
    expect(validate("mysql://h/app")).toBe(DATABASE_URL_MESSAGE);
    expect(validate("postgresql://localhost:5432/")).toBe(DATABASE_URL_MESSAGE);
    expect(validate("postgresql:///app")).toBe(DATABASE_URL_MESSAGE);
  });

  it("own asks the own-database setup question with true as the initial value", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_OWN,
      EMPTY_URL,
      MAIL_CONSOLE_RULE,
      { method: "confirm", message: M_OWN_SETUP, answer: false },
    ]);
    await expect(answers).resolves.toMatchObject({ setup: false });
    expect(promptFor(calls, M_OWN_SETUP).input.initialValue).toBe(true);
    expect(messages(calls)).not.toContain(M_SETUP);
  });

  it("own with --setup asks no setup question and sets setup", async () => {
    const { answers, calls } = askByRules({ ...DATABASE_QUIET, setup: true }, [
      CHOOSE_OWN,
      EMPTY_URL,
      MAIL_CONSOLE_RULE,
    ]);
    await expect(answers).resolves.toMatchObject({ setup: true });
    expect(calls.some((call) => call.method === "confirm")).toBe(false);
  });

  it("--database own skips the database select but asks the URL", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, database: "own" },
      [EMPTY_URL, MAIL_CONSOLE_RULE, OWN_SETUP_YES],
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: ACME_DEFAULT_URL },
    });
    expect(messages(calls)).not.toContain(M_DATABASE);
  });

  it("--database-url skips both database questions", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, database: "own", databaseUrl: OWN_URL },
      [MAIL_CONSOLE_RULE, OWN_SETUP_YES],
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: OWN_URL },
    });
    expect(messages(calls)).not.toContain(M_DATABASE);
    expect(messages(calls)).not.toContain(M_DATABASE_URL);
  });

  it("--skip-docker without --database asks no database question and keeps docker", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, docker: false },
      [MAIL_CONSOLE_RULE],
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
    });
    expect(messages(calls)).not.toContain(M_DATABASE);
  });

  it("without install asks no database question and keeps docker", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, install: false, docker: false },
      [MAIL_CONSOLE_RULE],
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
    });
    expect(messages(calls)).not.toContain(M_DATABASE);
  });

  it("--skip-docker with --database own keeps the own database", async () => {
    const { answers } = askByRules(
      {
        ...DATABASE_QUIET,
        docker: false,
        database: "own",
        databaseUrl: OWN_URL,
      },
      [MAIL_CONSOLE_RULE, OWN_SETUP_YES],
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: OWN_URL },
    });
  });
});

describe("collectAnswers: the database with --yes", () => {
  it("--yes alone takes docker and the local mailpit", async () => {
    const { answers, calls } = ask({ yes: true, database: null }, []);
    await expect(answers).resolves.toStrictEqual({
      modules: [],
      locales: ["en"],
      defaultLocale: "en",
      title: "Acme Shop",
      adminEmail: null,
      storage: null,
      mail: MAILPIT,
      setup: true,
      database: { kind: "docker" },
      redisUrl: null,
    });
    expect(calls).toEqual([]);
  });

  it("--yes --database own takes console mail, setup and the default URL", async () => {
    const { answers, calls } = ask({ yes: true, database: "own" }, []);
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: ACME_DEFAULT_URL },
      mail: { provider: "console" },
      setup: true,
      redisUrl: null,
    });
    expect(calls).toEqual([]);
  });

  it("--yes --database-url keeps the URL", async () => {
    const { answers } = ask(
      { yes: true, database: "own", databaseUrl: OWN_URL },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: OWN_URL },
      mail: { provider: "console" },
    });
  });

  it("--yes --database own --mail-provider smtp without --smtp-host is rejected", async () => {
    const { answers } = ask(
      { yes: true, database: "own", mailProvider: "smtp" },
      [],
    );
    await expect(answers).rejects.toThrow(
      "--mail-provider smtp with --database own needs --smtp-host",
    );
  });

  it("--yes --database own --smtp-host 127.0.0.1 is a real relay, not mailpit", async () => {
    const { answers } = ask(
      {
        yes: true,
        database: "own",
        mailProvider: "smtp",
        smtpHost: "127.0.0.1",
      },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "127.0.0.1",
      port: 587,
      user: null,
      pass: null,
    });
  });

  it("--yes --database own --mail-provider resend keeps resend", async () => {
    const { answers } = ask(
      {
        yes: true,
        database: "own",
        mailProvider: "resend",
        resendApiKey: "re_x",
      },
      [],
    );
    expect(await mailOf(answers)).toStrictEqual({
      provider: "resend",
      apiKey: "re_x",
    });
  });
});

describe("collectAnswers: smtp with an own database", () => {
  it("a typed 127.0.0.1 host is a real relay and the port is asked", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_OWN,
      EMPTY_URL,
      { method: "select", message: M_SEND_MAIL, answer: "smtp" },
      { method: "text", message: /^SMTP host/, answer: "127.0.0.1" },
      { method: "text", message: "SMTP port", answer: "2525" },
      { method: "text", message: /^SMTP user/, answer: "" },
      OWN_SETUP_YES,
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: false,
      host: "127.0.0.1",
      port: 2525,
      user: null,
      pass: null,
    });
    expect(messages(calls)).toContain("SMTP port");
  });

  it("a typed 127.0.0.1 host with Docker stays the local mailpit", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_DOCKER,
      { method: "select", message: M_SEND_MAIL, answer: "smtp" },
      { method: "text", message: /^SMTP host/, answer: "127.0.0.1" },
      { method: "confirm", message: M_SETUP, answer: true },
    ]);
    expect(await mailOf(answers)).toStrictEqual({
      provider: "smtp",
      localMailpit: true,
    });
    expect(messages(calls)).not.toContain("SMTP port");
  });
});

describe("collectAnswers: Redis with an own database", () => {
  it("own with jobs and an empty Redis answer takes redis://localhost:6379", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, modules: ["jobs"] },
      [
        CHOOSE_OWN,
        EMPTY_URL,
        MAIL_CONSOLE_RULE,
        { method: "text", message: M_REDIS, answer: "" },
        OWN_SETUP_YES,
      ],
      { modules: WITH_MAIL_MODULES },
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["jobs"],
      redisUrl: "redis://localhost:6379",
    });
    expect(promptFor(calls, M_REDIS).input.defaultValue).toBe(
      "redis://localhost:6379",
    );
  });

  it("own with jobs keeps a typed Redis URL", async () => {
    const { answers } = askByRules(
      { ...DATABASE_QUIET, modules: ["jobs"] },
      [
        CHOOSE_OWN,
        EMPTY_URL,
        MAIL_CONSOLE_RULE,
        { method: "text", message: M_REDIS, answer: "redis://r:6380" },
        OWN_SETUP_YES,
      ],
      { modules: WITH_MAIL_MODULES },
    );
    await expect(answers).resolves.toMatchObject({
      redisUrl: "redis://r:6380",
    });
  });

  it("the Redis prompt accepts redis:// and rediss:// and rejects other schemes", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, modules: ["jobs"] },
      [
        CHOOSE_OWN,
        EMPTY_URL,
        MAIL_CONSOLE_RULE,
        { method: "text", message: M_REDIS, answer: "" },
        OWN_SETUP_YES,
      ],
      { modules: WITH_MAIL_MODULES },
    );
    await answers;
    const validate = validatorOf(promptFor(calls, M_REDIS));
    expect(validate("redis://r:6380")).toBeUndefined();
    expect(validate("rediss://r:6380")).toBeUndefined();
    expect(validate("ftp://x")).toEqual(expect.any(String));
    expect(validate("http://r:6380")).toEqual(expect.any(String));
  });

  it("own without jobs asks no Redis question and gives a null Redis URL", async () => {
    const { answers, calls } = askByRules(
      DATABASE_QUIET,
      [CHOOSE_OWN, EMPTY_URL, MAIL_CONSOLE_RULE, OWN_SETUP_YES],
      { modules: WITH_MAIL_MODULES },
    );
    await expect(answers).resolves.toMatchObject({ redisUrl: null });
    expect(messages(calls).some((message) => /Redis/.test(message))).toBe(
      false,
    );
  });

  it("docker with jobs asks no Redis question", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, modules: ["jobs"] },
      [
        CHOOSE_DOCKER,
        MAIL_CONSOLE_RULE,
        { method: "confirm", message: M_SETUP, answer: true },
      ],
      { modules: WITH_MAIL_MODULES },
    );
    await expect(answers).resolves.toMatchObject({ redisUrl: null });
    expect(messages(calls).some((message) => /Redis/.test(message))).toBe(
      false,
    );
  });

  it("--yes with an own database and jobs asks nothing and leaves the Redis URL null", async () => {
    const { answers, calls } = askWith(
      WITH_MAIL_MODULES,
      { yes: true, database: "own", modules: ["jobs"] },
      [],
    );
    await expect(answers).resolves.toMatchObject({
      modules: ["jobs"],
      redisUrl: null,
    });
    expect(calls).toEqual([]);
  });
});

const REDIS_URL_MESSAGE = "Redis URL: expected a redis:// or rediss:// URL";

describe("collectAnswers: trimming the database URL answer", () => {
  it("the URL prompt treats blank input as empty and validates the trimmed value", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_OWN,
      EMPTY_URL,
      MAIL_CONSOLE_RULE,
      OWN_SETUP_YES,
    ]);
    await answers;
    const validate = validatorOf(promptFor(calls, M_DATABASE_URL));
    expect(validate("   ")).toBeUndefined();
    expect(validate(" postgresql://localhost:5432/app ")).toBeUndefined();
  });

  it("stores a typed URL without the surrounding spaces", async () => {
    const { answers } = askByRules(DATABASE_QUIET, [
      CHOOSE_OWN,
      {
        method: "text",
        message: M_DATABASE_URL,
        answer: "  postgresql://app_user@db.example.com:5433/app  ",
      },
      MAIL_CONSOLE_RULE,
      OWN_SETUP_YES,
    ]);
    await expect(answers).resolves.toMatchObject({
      database: {
        kind: "own",
        url: "postgresql://app_user@db.example.com:5433/app",
      },
    });
  });

  it("a blank answer takes the default URL built from the slug", async () => {
    const { answers } = askByRules(
      DATABASE_QUIET,
      [
        CHOOSE_OWN,
        { method: "text", message: M_DATABASE_URL, answer: "   " },
        MAIL_CONSOLE_RULE,
        OWN_SETUP_YES,
      ],
      { slug: "my-app" },
    );
    await expect(answers).resolves.toMatchObject({
      database: {
        kind: "own",
        url: "postgresql://postgres:postgres@localhost:5432/my_app",
      },
    });
  });

  it("labels the database options exactly docker and own", async () => {
    const { answers, calls } = askByRules(DATABASE_QUIET, [
      CHOOSE_DOCKER,
      MAIL_CONSOLE_RULE,
      { method: "confirm", message: M_SETUP, answer: true },
    ]);
    await answers;
    const options = promptFor(calls, M_DATABASE).input.options ?? [];
    expect(options[0]?.label).toBe("docker");
    expect(options[1]?.label).toBe("own");
  });
});

function askRedis(answer: string) {
  return askByRules(
    { ...DATABASE_QUIET, modules: ["jobs"] },
    [
      CHOOSE_OWN,
      EMPTY_URL,
      MAIL_CONSOLE_RULE,
      { method: "text", message: M_REDIS, answer },
      OWN_SETUP_YES,
    ],
    { modules: WITH_MAIL_MODULES },
  );
}

describe("collectAnswers: trimming and validating the Redis URL", () => {
  it("the Redis prompt accepts blank and padded input and rejects others with the Redis message", async () => {
    const { answers, calls } = askRedis("");
    await answers;
    const validate = validatorOf(promptFor(calls, M_REDIS));
    expect(validate("")).toBeUndefined();
    expect(validate("   ")).toBeUndefined();
    expect(validate(" redis://r:6380 ")).toBeUndefined();
    expect(validate("ftp://x")).toBe(REDIS_URL_MESSAGE);
    expect(validate("xredis://r:6380")).toBe(REDIS_URL_MESSAGE);
    expect(validate("redis://r 6380")).toBe(REDIS_URL_MESSAGE);
  });

  it("stores a padded Redis URL without the spaces", async () => {
    const { answers } = askRedis(" redis://r:6380 ");
    await expect(answers).resolves.toMatchObject({
      redisUrl: "redis://r:6380",
    });
  });

  it("a blank Redis answer takes redis://localhost:6379", async () => {
    const { answers } = askRedis("   ");
    await expect(answers).resolves.toMatchObject({
      redisUrl: "redis://localhost:6379",
    });
  });
});

describe("collectAnswers: own database without npm install", () => {
  it("--yes with --skip-install and an own database turns setup off", async () => {
    const { answers, calls } = ask(
      { yes: true, install: false, docker: false, database: "own" },
      [],
    );
    await expect(answers).resolves.toMatchObject({ setup: false });
    expect(calls).toEqual([]);
  });
});

const TAKE_DEFAULT_CONFIRM = (input: { initialValue?: unknown }) =>
  input.initialValue;

function askWithoutDocker(overrides: Partial<CreateCliArgs>) {
  const { prompter, calls } = scriptedPrompter([]);
  return {
    calls,
    answers: collectAnswers({
      args: args(overrides),
      slug: "acme-shop",
      modules: MODULES,
      shippedLocales: SHIPPED_LOCALES,
      prompter,
      dockerAvailable: false,
    }),
  };
}

describe("collectAnswers: without Docker", () => {
  it("asked, the database select starts on own", async () => {
    const { answers, calls } = askByRules(
      DATABASE_QUIET,
      [CHOOSE_OWN, EMPTY_URL, MAIL_CONSOLE_RULE, OWN_SETUP_YES],
      { dockerAvailable: false },
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: ACME_DEFAULT_URL },
    });
    expect(promptFor(calls, M_DATABASE).input.initialValue).toBe("own");
  });

  it("asked, choosing docker makes the Docker setup confirm start on no", async () => {
    const { answers, calls } = askByRules(
      DATABASE_QUIET,
      [
        CHOOSE_DOCKER,
        MAIL_CONSOLE_RULE,
        { method: "confirm", message: M_SETUP, answer: TAKE_DEFAULT_CONFIRM },
      ],
      { dockerAvailable: false },
    );
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
      setup: false,
    });
    expect(promptFor(calls, M_SETUP).input.initialValue).toBe(false);
  });

  it("asked with --database docker, the Docker setup confirm starts on no", async () => {
    const { answers, calls } = askByRules(
      { ...DATABASE_QUIET, database: "docker" },
      [
        MAIL_CONSOLE_RULE,
        { method: "confirm", message: M_SETUP, answer: true },
      ],
      { dockerAvailable: false },
    );
    await expect(answers).resolves.toMatchObject({ setup: true });
    expect(promptFor(calls, M_SETUP).input.initialValue).toBe(false);
  });

  it("asked with Docker, the defaults stay docker and yes", async () => {
    const { answers, calls } = askByRules(
      DATABASE_QUIET,
      [
        CHOOSE_DOCKER,
        MAIL_CONSOLE_RULE,
        { method: "confirm", message: M_SETUP, answer: TAKE_DEFAULT_CONFIRM },
      ],
      { dockerAvailable: true },
    );
    await expect(answers).resolves.toMatchObject({ setup: true });
    expect(promptFor(calls, M_DATABASE).input.initialValue).toBe("docker");
    expect(promptFor(calls, M_SETUP).input.initialValue).toBe(true);
  });

  it("asked, an own database keeps the own setup confirm on yes", async () => {
    const { answers, calls } = askByRules(
      DATABASE_QUIET,
      [CHOOSE_OWN, EMPTY_URL, MAIL_CONSOLE_RULE, OWN_SETUP_YES],
      { dockerAvailable: false },
    );
    await answers;
    expect(promptFor(calls, M_OWN_SETUP).input.initialValue).toBe(true);
  });

  it.each([
    [{ yes: true, database: null }],
    [{ yes: true, database: "docker" as const }],
  ])("%j keeps the Docker database and turns setup off", async (overrides) => {
    const { answers, calls } = askWithoutDocker(overrides);
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
      setup: false,
    });
    expect(calls).toEqual([]);
  });

  it("--yes --setup keeps setup on", async () => {
    const { answers } = askWithoutDocker({
      yes: true,
      database: null,
      setup: true,
    });
    await expect(answers).resolves.toMatchObject({
      database: { kind: "docker" },
      setup: true,
    });
  });

  it("--yes with an own database still sets up", async () => {
    const { answers } = askWithoutDocker({ yes: true, database: "own" });
    await expect(answers).resolves.toMatchObject({
      database: { kind: "own", url: ACME_DEFAULT_URL },
      setup: true,
    });
  });

  it("--yes with Docker sets up as before", async () => {
    const { prompter } = scriptedPrompter([]);
    await expect(
      collectAnswers({
        args: args({ yes: true, database: null }),
        slug: "acme-shop",
        modules: MODULES,
        shippedLocales: SHIPPED_LOCALES,
        prompter,
        dockerAvailable: true,
      }),
    ).resolves.toMatchObject({ database: { kind: "docker" }, setup: true });
  });
});

describe("askProjectName", () => {
  const RULE =
    "use lowercase letters, digits and hyphens, start with a letter, 2-50 characters";

  it("asks Project name with the suggestion as the default and returns the answer", async () => {
    const { prompter, calls } = scriptedPrompter([
      { method: "text", answer: "acme-portal" },
    ]);
    await expect(askProjectName(prompter, "acme")).resolves.toBe("acme-portal");
    expect(calls).toEqual([
      {
        method: "text",
        input: {
          message: "Project name",
          defaultValue: "acme",
          placeholder: "acme",
          validate: expect.any(Function),
        },
      },
    ]);
  });

  it("an empty answer gives the suggestion", async () => {
    const { prompter } = scriptedPrompter([{ method: "text", answer: "" }]);
    await expect(askProjectName(prompter, "acme")).resolves.toBe("acme");
  });

  it.each([
    [" acme-portal ", "acme-portal"],
    ["  ", "acme"],
  ])(
    "the answer %j gives %s and passes the validation",
    async (answer, name) => {
      const { prompter, calls } = scriptedPrompter([
        { method: "text", answer },
      ]);
      await expect(askProjectName(prompter, "acme")).resolves.toBe(name);
      const validate = validatorOf(callFor(calls, "Project name"));
      expect(validate(answer)).toBeUndefined();
    },
  );

  it("validates the answer with the project-name rule and accepts the empty default", async () => {
    const { prompter, calls } = scriptedPrompter([
      { method: "text", answer: "acme-portal" },
    ]);
    await askProjectName(prompter, "acme");
    const validate = validatorOf(callFor(calls, "Project name"));
    expect(validate("Bad_Name")).toBe(
      `Project name "Bad_Name": ${RULE}\nTry: bad-name`,
    );
    expect(validate("a")).toBe(`Project name "a": ${RULE}`);
    expect(validate("apps/web")).toBe(
      `Project name "apps/web": ${RULE}\nTry: apps-web`,
    );
    expect(validate("acme-portal")).toBeUndefined();
    expect(validate("")).toBeUndefined();
  });

  it("passes a cancelled prompt on", async () => {
    const { prompter } = scriptedPrompter([
      { method: "text", answer: new CancelledError() },
    ]);
    await expect(askProjectName(prompter, "acme")).rejects.toBeInstanceOf(
      CancelledError,
    );
  });
});
