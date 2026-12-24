import type { ReactElement } from "react";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";
import { readDrawnQr } from "./helpers/read-qr";

const {
  request,
  getOrgContext,
  readState,
  enable,
  verifyTotp,
  disable,
  generateBackupCodes,
  navigate,
  refresh,
  toastSuccess,
} = vi.hoisted(() => ({
  request: {
    locale: "en",
    messages: {} as Record<string, unknown>,
    config: {} as Record<string, unknown>,
  },
  getOrgContext: vi.fn(),
  readState: vi.fn(),
  enable: vi.fn(),
  verifyTotp: vi.fn(),
  disable: vi.fn(),
  generateBackupCodes: vi.fn(),
  navigate: vi.fn(),
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getLocale: async () => request.locale,
    getTranslations: async (namespace?: string) =>
      createTranslator({
        locale: request.locale,
        messages: request.messages,
        namespace: namespace as never,
      }),
  };
});
vi.mock("@/shared/lib/auth/org-context", () => ({ getOrgContext }));
vi.mock("../../services/queries/two-factor-state-query", () => ({
  getTwoFactorStateQuery: readState,
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    twoFactor: { enable, verifyTotp, disable, generateBackupCodes },
  },
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return request.config;
  },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return request.config;
  },
}));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({
    push: navigate,
    replace: navigate,
    prefetch: vi.fn(),
    refresh,
  }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: toastSuccess } }));

import { slots } from "../../slots";
import { TwoFactorSection } from "../two-factor-section";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const PASSWORD = "Password-123";
const RAW_MESSAGE = "raw server text";

const KEY = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const SHOWN_KEY = "GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ";
const ADDRESS =
  "otpauth://totp/Gato:basia@example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Gato";
const CODES = [
  "aB3dE-fG7hJ",
  "Kx9Lm-2PqRs",
  "Qw4Er-tY6uI",
  "Zx1Cv-bN8mK",
  "Pl0Ok-mI9jN",
  "Uh7Bg-vY5tF",
  "Cr2Dx-eS3wA",
  "Hj5Kl-oP4iU",
  "Tn6Yb-gV1fC",
  "Rd8Ew-sX2qZ",
];

const SECOND_SHOWN_KEY = "MFRG GZDF MZTW Q2LK NNWG 23TP OBYX E43U";
const SECOND_ADDRESS =
  "otpauth://totp/Gato:basia@example.com?secret=MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U&issuer=Gato";
const SECOND_CODES = [
  "Aa1Bb-Cc2Dd",
  "Ee3Ff-Gg4Hh",
  "Ii5Jj-Kk6Ll",
  "Mm7Nn-Oo8Pp",
  "Qq9Rr-Ss0Tt",
  "Uu1Vv-Ww2Xx",
  "Yy3Zz-Ab4Cd",
  "Ef5Gh-Ij6Kl",
  "Mn7Op-Qr8St",
  "Uv9Wx-Yz0Ab",
];

const ENABLED = {
  data: { method: "totp", totpURI: ADDRESS, backupCodes: CODES },
  error: null,
};
const ENABLED_AGAIN = {
  data: { method: "totp", totpURI: SECOND_ADDRESS, backupCodes: SECOND_CODES },
  error: null,
};
const FIRST_CODE_ACCEPTED = {
  data: { token: "old-token", user: { id: USER_ID, twoFactorEnabled: false } },
  error: null,
};
const DISABLED = { data: { status: true }, error: null };
const NEW_CODES = {
  data: { status: true, backupCodes: SECOND_CODES },
  error: null,
};

const OFF = { status: "off" };
const NEEDS_PASSWORD = { status: "needs-password" };
const ON_WITH_7 = { status: "on", remainingBackupCodes: 7 };
const ON_WITH_10 = { status: "on", remainingBackupCodes: 10 };

const OWN_CONTEXT = {
  userId: USER_ID,
  organizationId: "org-1",
  orgRole: "member",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "UTC",
};

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn } as Record<string, unknown>,
  title: "Two-factor authentication",
  needsPassword: "Set a password first.",
  forgotHref: "/en/forgot-password",
  forgot: "Forgot your password?",
  descriptionOff:
    "When you sign in with your password, we also ask for a code from an app on your phone.",
  otherMethods:
    "While this is on, you can sign in only with your password and a code.",
  password: "Current password",
  turnOn: "Turn on",
  turnOff: "Turn off",
  newCodes: "Create new backup codes",
  newCodesHint: "The previous codes will stop working.",
  turnOffHint:
    "Your backup codes stop working, and a password alone is enough to sign in.",
  scan: "Scan the code with your authenticator app or enter the key by hand.",
  qr: "QR code for your authenticator app",
  key: "Key",
  code: "Code from the app",
  confirm: "Confirm",
  backupTitle: "Backup codes",
  backupWarning:
    "Save these codes in a safe place. Each works once, and you will not see them again.",
  saved: "I have saved the codes",
  on7: "On. Backup codes left: 7.",
  on10: "On. Backup codes left: 10.",
  on0: "On. Backup codes left: 0.",
  toastOn: "Two-factor authentication is on",
  toastOff: "Two-factor authentication is off",
  blocked: "Not available while you act as another user.",
  wrongPassword: "The password is wrong.",
  wrongCode:
    "The code is wrong or was already used. Check that your phone sets its time automatically.",
  alreadyOn: "Two-factor authentication is already on. Refresh the page.",
  emailNotVerified: "Confirm your email address first.",
  rateLimited: "Too many attempts in a short time. Wait 10 seconds.",
  tryAgain: "The previous attempt is still being checked. Try again.",
  generic: "Something went wrong. Try again.",
  connection: "Connection error. Please try again.",
};

const PL: typeof EN = {
  locale: "pl",
  messages: { ...corePl, auth: authPl },
  title: "Uwierzytelnianie dwuskładnikowe",
  needsPassword: "Najpierw ustaw hasło.",
  forgotHref: "/forgot-password",
  forgot: "Zapomniałeś hasła?",
  descriptionOff:
    "Przy logowaniu hasłem poprosimy też o kod z aplikacji na telefonie.",
  otherMethods:
    "Gdy ta opcja jest włączona, zalogujesz się tylko hasłem i kodem.",
  password: "Obecne hasło",
  turnOn: "Włącz",
  turnOff: "Wyłącz",
  newCodes: "Utwórz nowe kody zapasowe",
  newCodesHint: "Poprzednie kody przestaną działać.",
  turnOffHint:
    "Kody zapasowe przestaną działać, a do logowania wystarczy samo hasło.",
  scan: "Zeskanuj kod w aplikacji uwierzytelniającej albo wpisz klucz ręcznie.",
  qr: "Kod QR dla aplikacji uwierzytelniającej",
  key: "Klucz",
  code: "Kod z aplikacji",
  confirm: "Potwierdź",
  backupTitle: "Kody zapasowe",
  backupWarning:
    "Zapisz te kody w bezpiecznym miejscu. Każdy działa raz i nie zobaczysz ich ponownie.",
  saved: "Kody są zapisane",
  on7: "Włączone. Pozostałe kody zapasowe: 7.",
  on10: "Włączone. Pozostałe kody zapasowe: 10.",
  on0: "Włączone. Pozostałe kody zapasowe: 0.",
  toastOn: "Uwierzytelnianie dwuskładnikowe jest włączone",
  toastOff: "Uwierzytelnianie dwuskładnikowe jest wyłączone",
  blocked: "Niedostępne, gdy działasz jako inny użytkownik.",
  wrongPassword: "Hasło jest nieprawidłowe.",
  wrongCode:
    "Kod jest nieprawidłowy albo został już użyty. Sprawdź, czy telefon ustawia czas automatycznie.",
  alreadyOn:
    "Uwierzytelnianie dwuskładnikowe jest już włączone. Odśwież stronę.",
  emailNotVerified: "Najpierw potwierdź swój adres e-mail.",
  rateLimited: "Zbyt wiele prób w krótkim czasie. Odczekaj 10 sekund.",
  tryAgain: "Poprzednia próba jest jeszcze sprawdzana. Spróbuj ponownie.",
  generic: "Coś poszło nie tak. Spróbuj ponownie.",
  connection: "Wystąpił błąd połączenia. Spróbuj ponownie.",
};

function refused(status: number, code?: string) {
  return {
    data: null,
    error: { status, statusText: "x", message: RAW_MESSAGE, code },
  };
}

async function sectionFor(
  state: unknown,
  texts: typeof EN,
): Promise<ReactElement> {
  readState.mockResolvedValue(state);
  request.locale = texts.locale;
  request.messages = texts.messages;
  return (
    <TestIntlProvider locale={texts.locale} messages={texts.messages}>
      {await TwoFactorSection({ userId: USER_ID })}
    </TestIntlProvider>
  );
}

async function open(state: unknown, texts: typeof EN = EN) {
  const user = userEvent.setup();
  const view = render(await sectionFor(state, texts));
  return {
    user,
    container: view.container,
    async serverAnswers(next: unknown) {
      view.rerender(await sectionFor(next, texts));
    },
  };
}

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

async function turnOn(user: UserEvent, texts: typeof EN = EN): Promise<void> {
  await user.type(screen.getByLabelText(texts.password), PASSWORD);
  await user.click(button(texts.turnOn));
}

async function sendCode(
  user: UserEvent,
  code: string,
  texts: typeof EN = EN,
): Promise<void> {
  const field = await screen.findByRole("textbox", { name: texts.code });
  await user.clear(field);
  await user.type(field, code);
  await user.click(button(texts.confirm));
}

async function confirmWithPassword(
  user: UserEvent,
  action: string,
  texts: typeof EN = EN,
): Promise<void> {
  await user.click(button(action));
  await user.type(
    await screen.findByLabelText(texts.password),
    `${PASSWORD}{Enter}`,
  );
}

function shownCodes(codes: readonly string[]): string[] {
  return codes.filter((code) => screen.queryByText(code) !== null);
}

function impersonate(): void {
  getOrgContext.mockResolvedValue({
    ...OWN_CONTEXT,
    impersonatedBy: ADMIN_ID,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  request.config = { auth: { twoFactor: true } };
  getOrgContext.mockResolvedValue(OWN_CONTEXT);
  enable.mockResolvedValue(ENABLED);
  verifyTotp.mockResolvedValue(FIRST_CODE_ACCEPTED);
  disable.mockResolvedValue(DISABLED);
  generateBackupCodes.mockResolvedValue(NEW_CODES);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/en/account");
});

describe("TwoFactorSection with the setting off", () => {
  it.each([{}, { auth: {} }, { auth: { twoFactor: false } }])(
    "renders nothing for the config %j",
    async (config) => {
      request.config = config;

      const { container } = await open(ON_WITH_7);

      expect(container).toBeEmptyDOMElement();
      expect(readState).not.toHaveBeenCalled();
    },
  );
});

describe("TwoFactorSection when the state cannot be read", () => {
  it("passes the refusal of the query on", async () => {
    readState.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(TwoFactorSection({ userId: USER_ID })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
  });
});

describe.each([EN, PL])("TwoFactorSection states ($locale)", (texts) => {
  it("sends a user without a password to set one", async () => {
    await open(NEEDS_PASSWORD, texts);

    expect(screen.getByText(texts.title)).toBeVisible();
    expect(screen.getByText(texts.needsPassword)).toBeVisible();
    expect(screen.getByRole("link")).toHaveAttribute("href", texts.forgotHref);
    expect(screen.queryByLabelText(texts.password)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("explains the factor and asks for the password while it is off", async () => {
    await open(OFF, texts);

    expect(screen.getByText(texts.title)).toBeVisible();
    expect(screen.getByText(texts.descriptionOff)).toBeVisible();
    expect(screen.getByText(texts.otherMethods)).toBeVisible();
    expect(screen.getByLabelText(texts.password)).toHaveAttribute(
      "type",
      "password",
    );
    expect(button(texts.turnOn)).toBeEnabled();
    expect(screen.getByRole("link", { name: texts.forgot })).toHaveAttribute(
      "href",
      texts.forgotHref,
    );
    expect(screen.queryByText(texts.needsPassword)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: texts.turnOff }),
    ).not.toBeInTheDocument();
  });

  it.each([
    [ON_WITH_7, texts.on7],
    [{ status: "on", remainingBackupCodes: 0 }, texts.on0],
  ])("shows %j and both actions", async (state, description) => {
    await open(state, texts);

    expect(screen.getByText(texts.title)).toBeVisible();
    expect(screen.getByText(description)).toBeVisible();
    expect(button(texts.newCodes)).toBeEnabled();
    expect(button(texts.turnOff)).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: texts.turnOn }),
    ).not.toBeInTheDocument();
  });

  it("shows the QR code, the key and the code field, but no backup code yet", async () => {
    const { user } = await open(OFF, texts);

    await turnOn(user, texts);

    expect(await screen.findByRole("img", { name: texts.qr })).toBeVisible();
    expect(screen.getByText(texts.scan)).toBeVisible();
    expect(screen.getByText(texts.key)).toBeVisible();
    expect(screen.getByText(SHOWN_KEY)).toBeVisible();
    expect(screen.getByRole("textbox", { name: texts.code })).toBeVisible();
    expect(shownCodes(CODES)).toEqual([]);
    expect(
      screen.queryByRole("button", { name: texts.saved }),
    ).not.toBeInTheDocument();
  });

  it("shows the ten codes after the first valid code and the new state after they are saved", async () => {
    const { user, serverAnswers } = await open(OFF, texts);
    await turnOn(user, texts);
    await sendCode(user, "559145", texts);

    expect(await screen.findByText(texts.backupTitle)).toBeVisible();
    expect(screen.getByText(texts.backupWarning)).toBeVisible();
    expect(shownCodes(CODES)).toHaveLength(10);
    expect(refresh).not.toHaveBeenCalled();

    await user.click(button(texts.saved));

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith(texts.toastOn);
    await serverAnswers(ON_WITH_10);
    expect(screen.getByText(texts.on10)).toBeVisible();
    expect(shownCodes(CODES)).toEqual([]);
    expect(document.body).not.toHaveTextContent(SHOWN_KEY);
  });

  it.each([
    [400, "INVALID_PASSWORD", texts.wrongPassword],
    [400, "TOTP_ALREADY_ENABLED", texts.alreadyOn],
    [403, "TWO_FACTOR_EMAIL_NOT_VERIFIED", texts.emailNotVerified],
    [429, undefined, texts.rateLimited],
    [429, "TWO_FACTOR_TRY_AGAIN", texts.tryAgain],
    [500, undefined, texts.generic],
    [400, "SOMETHING_NEW", texts.generic],
  ])("announces the answer %i %s to turning on", async (status, code, text) => {
    enable.mockResolvedValue(refused(status, code));
    const { user } = await open(OFF, texts);

    await turnOn(user, texts);

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(RAW_MESSAGE);
    expect(refresh).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it.each([
    [401, "INVALID_CODE", texts.wrongCode],
    [403, "TWO_FACTOR_NOT_PENDING", texts.alreadyOn],
    [403, "TWO_FACTOR_EMAIL_NOT_VERIFIED", texts.emailNotVerified],
    [403, "TWO_FACTOR_PASSWORD_MISSING", texts.needsPassword],
    [429, undefined, texts.rateLimited],
    [429, "TWO_FACTOR_TRY_AGAIN", texts.tryAgain],
    [500, undefined, texts.generic],
  ])(
    "announces the answer %i %s to the first code and keeps the QR code",
    async (status, code, text) => {
      verifyTotp.mockResolvedValue(refused(status, code));
      const { user } = await open(OFF, texts);
      await turnOn(user, texts);

      await sendCode(user, "829898", texts);

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(screen.getByRole("img", { name: texts.qr })).toBeVisible();
      expect(screen.getByText(SHOWN_KEY)).toBeVisible();
      expect(shownCodes(CODES)).toEqual([]);
      expect(document.body).not.toHaveTextContent(RAW_MESSAGE);
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it.each([
    [NEEDS_PASSWORD, texts.needsPassword],
    [OFF, texts.descriptionOff],
    [ON_WITH_7, texts.on7],
  ])(
    "shows only the state %j while acting as another user",
    async (state, description) => {
      impersonate();

      await open(state, texts);

      expect(screen.getByText(texts.title)).toBeVisible();
      expect(screen.getByText(description)).toBeVisible();
      expect(screen.getByText(texts.blocked)).toBeVisible();
      expect(document.querySelectorAll("input, button, form")).toHaveLength(0);
    },
  );

  it("does not speak of another user in an own session", async () => {
    await open(ON_WITH_7, texts);

    expect(screen.queryByText(texts.blocked)).not.toBeInTheDocument();
  });
});

describe("TwoFactorSection while turning on", () => {
  it("sends the password and only then the code, without its spaces", async () => {
    const { user } = await open(OFF);
    await turnOn(user);
    expect(enable).toHaveBeenCalledTimes(1);
    expect(enable.mock.calls[0]?.[0]).toMatchObject({ password: PASSWORD });
    expect(verifyTotp).not.toHaveBeenCalled();

    await sendCode(user, " 559 145 ");

    await waitFor(() => expect(verifyTotp).toHaveBeenCalledTimes(1));
    expect(verifyTotp.mock.calls[0]?.[0]).toEqual({ code: "559145" });
  });

  it("puts the address from the server into the QR code", async () => {
    const { user } = await open(OFF);

    await turnOn(user);

    expect(readDrawnQr(await screen.findByRole("img"))).toBe(ADDRESS);
  });

  it("gives the key without spaces when it is copied", async () => {
    const { user } = await open(OFF);
    await turnOn(user);
    const key = await screen.findByText(SHOWN_KEY);
    window.getSelection()?.selectAllChildren(key);
    const setData = vi.fn();
    const copy = createEvent.copy(key, { clipboardData: { setData } });

    fireEvent(key, copy);

    expect(setData).toHaveBeenCalledWith("text/plain", KEY);
    expect(copy.defaultPrevented).toBe(true);
  });

  it("asks a phone keyboard for digits and lets the app fill the code in", async () => {
    const { user } = await open(OFF);
    await turnOn(user);

    const field = await screen.findByRole("textbox", {
      name: "Code from the app",
    });

    expect(field).toHaveAttribute("inputmode", "numeric");
    expect(field).toHaveAttribute("autocomplete", "one-time-code");
  });

  it("does not ask the server without a password", async () => {
    const { user } = await open(OFF);

    await user.click(button("Turn on"));

    expect(enable).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("does not ask the server without a code", async () => {
    const { user } = await open(OFF);
    await turnOn(user);

    await sendCode(user, "   ");

    expect(verifyTotp).not.toHaveBeenCalled();
  });

  it("lets the user correct a wrong password", async () => {
    enable.mockResolvedValueOnce(refused(400, "INVALID_PASSWORD"));
    const { user } = await open(OFF);
    await turnOn(user);
    await screen.findByRole("alert");

    const password = screen.getByLabelText("Current password");
    await user.clear(password);
    await user.type(password, "Right-password-456{Enter}");

    expect(await screen.findByText(SHOWN_KEY)).toBeVisible();
    expect(enable.mock.calls[1]?.[0]).toMatchObject({
      password: "Right-password-456",
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("lets the user correct a wrong code", async () => {
    verifyTotp.mockResolvedValueOnce(refused(401, "INVALID_CODE"));
    const { user } = await open(OFF);
    await turnOn(user);
    await sendCode(user, "829898");
    await screen.findByRole("alert");

    await sendCode(user, "559145");

    expect(await screen.findByText("Backup codes")).toBeVisible();
    expect(shownCodes(CODES)).toHaveLength(10);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(enable).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the password", enable],
    ["the first code", verifyTotp],
  ])("announces a lost connection while sending %s", async (_step, call) => {
    call.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = await open(OFF);
    await turnOn(user);
    if (call === verifyTotp) {
      await sendCode(user, "559145");
    }

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Connection error. Please try again.",
    );
    expect(shownCodes(CODES)).toEqual([]);
  });

  it("starts one enrolment when the password is sent twice", async () => {
    const answer = Promise.withResolvers<unknown>();
    enable.mockReturnValue(answer.promise);
    const { user } = await open(OFF);

    await user.type(
      screen.getByLabelText("Current password"),
      `${PASSWORD}{Enter}{Enter}`,
    );
    await act(async () => answer.resolve(ENABLED));

    expect(await screen.findByText(SHOWN_KEY)).toBeVisible();
    expect(enable).toHaveBeenCalledTimes(1);
  });

  it("spends the first code once when it is sent twice", async () => {
    const answer = Promise.withResolvers<unknown>();
    verifyTotp.mockReturnValue(answer.promise);
    const { user } = await open(OFF);
    await turnOn(user);

    await user.type(
      await screen.findByRole("textbox", { name: "Code from the app" }),
      "559145{Enter}{Enter}",
    );
    await act(async () => answer.resolve(FIRST_CODE_ACCEPTED));

    expect(await screen.findByText("Backup codes")).toBeVisible();
    expect(verifyTotp).toHaveBeenCalledTimes(1);
  });

  it("keeps the backup codes on the page until they are saved, even when the server already says on", async () => {
    const { user, serverAnswers } = await open(OFF);
    await turnOn(user);
    await sendCode(user, "559145");
    await screen.findByText("Backup codes");

    await serverAnswers(ON_WITH_10);

    expect(shownCodes(CODES)).toHaveLength(10);
    expect(button("I have saved the codes")).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Turn off" }),
    ).not.toBeInTheDocument();
  });

  it("forgets an unfinished setup when the page is left and shows a new key next time", async () => {
    const first = await open(OFF);
    await turnOn(first.user);
    await screen.findByText(SHOWN_KEY);
    cleanup();
    enable.mockResolvedValue(ENABLED_AGAIN);

    const second = await open(OFF);
    expect(button("Turn on")).toBeEnabled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    await turnOn(second.user);

    expect(await screen.findByText(SECOND_SHOWN_KEY)).toBeVisible();
    expect(screen.queryByText(SHOWN_KEY)).not.toBeInTheDocument();
    await sendCode(second.user, "559145");
    await screen.findByText("Backup codes");
    expect(shownCodes(SECOND_CODES)).toHaveLength(10);
    expect(shownCodes(CODES)).toEqual([]);
  });

  it("leaves no secret, code or password in the browser storage, the address or a cookie", async () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const { user } = await open(OFF);
    const traces = () =>
      JSON.stringify([
        stored.mock.calls,
        { ...window.localStorage },
        { ...window.sessionStorage },
        window.location.href,
        window.history.state,
        document.cookie,
        navigate.mock.calls,
        refresh.mock.calls,
      ]);

    await turnOn(user);
    await screen.findByText(SHOWN_KEY);
    const afterKey = traces();
    await sendCode(user, "559145");
    await screen.findByText("Backup codes");
    const withCodes = traces();
    await user.click(button("I have saved the codes"));

    for (const trace of [afterKey, withCodes, traces()]) {
      expect(trace).not.toContain("GEZD");
      expect(trace).not.toContain("otpauth");
      expect(trace).not.toContain("aB3dE");
      expect(trace).not.toContain("Rd8Ew");
      expect(trace).not.toContain("559145");
      expect(trace).not.toContain("Password-123");
    }
    expect(window.location.pathname).toBe("/en/account");
    stored.mockRestore();
  });
});

describe.each([EN, PL])("TwoFactorSection while on ($locale)", (texts) => {
  it("asks for the password before turning off", async () => {
    const { user, serverAnswers } = await open(ON_WITH_7, texts);

    await user.click(button(texts.turnOff));
    const password = await screen.findByLabelText(texts.password);
    expect(password).toHaveAttribute("type", "password");
    expect(disable).not.toHaveBeenCalled();
    await user.type(password, `${PASSWORD}{Enter}`);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(disable).toHaveBeenCalledTimes(1);
    expect(disable.mock.calls[0]?.[0]).toEqual({ password: PASSWORD });
    expect(generateBackupCodes).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledWith(texts.toastOff);
    await serverAnswers(OFF);
    expect(button(texts.turnOn)).toBeEnabled();
    expect(screen.getByText(texts.descriptionOff)).toBeVisible();
  });

  it("asks for the password before creating new codes and shows them until they are saved", async () => {
    const { user, serverAnswers } = await open(ON_WITH_7, texts);

    await user.click(button(texts.newCodes));
    const password = await screen.findByLabelText(texts.password);
    expect(screen.getByText(texts.newCodesHint)).toBeVisible();
    expect(generateBackupCodes).not.toHaveBeenCalled();
    await user.type(password, `${PASSWORD}{Enter}`);

    expect(await screen.findByText(texts.backupWarning)).toBeVisible();
    expect(shownCodes(SECOND_CODES)).toHaveLength(10);
    expect(generateBackupCodes).toHaveBeenCalledTimes(1);
    expect(generateBackupCodes.mock.calls[0]?.[0]).toEqual({
      password: PASSWORD,
    });
    expect(disable).not.toHaveBeenCalled();
    await serverAnswers(ON_WITH_10);
    expect(shownCodes(SECOND_CODES)).toHaveLength(10);

    await user.click(button(texts.saved));

    expect(refresh).toHaveBeenCalled();
    await serverAnswers(ON_WITH_10);
    expect(await screen.findByText(texts.on10)).toBeVisible();
    expect(shownCodes(SECOND_CODES)).toEqual([]);
  });

  it.each([
    [texts.turnOff, disable],
    [texts.newCodes, generateBackupCodes],
  ])("changes nothing on a wrong password for %s", async (action, call) => {
    call.mockResolvedValue(refused(400, "INVALID_PASSWORD"));
    const { user } = await open(ON_WITH_7, texts);

    await confirmWithPassword(user, action, texts);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      texts.wrongPassword,
    );
    expect(shownCodes(SECOND_CODES)).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent(RAW_MESSAGE);
  });
});

describe.each([EN, PL])(
  "TwoFactorSection before turning off ($locale)",
  (texts) => {
    it("says what happens above the password field, and only there", async () => {
      const { user } = await open(ON_WITH_7, texts);
      expect(screen.queryByText(texts.turnOffHint)).not.toBeInTheDocument();

      await user.click(button(texts.turnOff));

      const hint = screen.getByText(texts.turnOffHint);
      expect(hint).toBeVisible();
      expect(
        hint.compareDocumentPosition(screen.getByLabelText(texts.password)) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(disable).not.toHaveBeenCalled();
    });

    it("does not say it before creating new codes", async () => {
      const { user } = await open(ON_WITH_7, texts);

      await user.click(button(texts.newCodes));

      expect(screen.getByText(texts.newCodesHint)).toBeVisible();
      expect(screen.queryByText(texts.turnOffHint)).not.toBeInTheDocument();
    });
  },
);

describe.each([
  { texts: EN, cancel: "Cancel" },
  { texts: PL, cancel: "Anuluj" },
])(
  "TwoFactorSection cancelled while on ($texts.locale)",
  ({ texts, cancel }) => {
    it.each([texts.turnOff, texts.newCodes])(
      "%s goes back to both actions and changes nothing",
      async (action) => {
        const { user } = await open(ON_WITH_7, texts);
        await user.click(button(action));
        expect(screen.getByLabelText(texts.password)).toBeVisible();

        await user.click(button(cancel));

        expect(screen.queryByLabelText(texts.password)).not.toBeInTheDocument();
        expect(screen.queryByText(texts.turnOffHint)).not.toBeInTheDocument();
        expect(button(texts.turnOff)).toBeEnabled();
        expect(button(texts.newCodes)).toBeEnabled();
        expect(disable).not.toHaveBeenCalled();
        expect(generateBackupCodes).not.toHaveBeenCalled();
      },
    );
  },
);

describe("TwoFactorSection failures while on", () => {
  it.each([
    ["Turn off", disable],
    ["Create new backup codes", generateBackupCodes],
  ])("announces a lost connection for %s", async (action, call) => {
    call.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = await open(ON_WITH_7);

    await confirmWithPassword(user, action);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Connection error. Please try again.",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    ["Turn off", disable],
    ["Create new backup codes", generateBackupCodes],
  ])(
    "asks the server once when %s is confirmed twice",
    async (action, call) => {
      const answer = Promise.withResolvers<unknown>();
      call.mockReturnValue(answer.promise);
      const { user } = await open(ON_WITH_7);

      await user.click(button(action));
      await user.type(
        await screen.findByLabelText("Current password"),
        `${PASSWORD}{Enter}{Enter}`,
      );
      await act(async () =>
        answer.resolve(call === disable ? DISABLED : NEW_CODES),
      );

      expect(call).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["Turn off", disable],
    ["Create new backup codes", generateBackupCodes],
  ])(
    "does not ask the server for %s without a password",
    async (action, call) => {
      const { user } = await open(ON_WITH_7);

      await user.click(button(action));
      await user.type(
        await screen.findByLabelText("Current password"),
        "{Enter}",
      );

      expect(call).not.toHaveBeenCalled();
    },
  );

  it("keeps new backup codes out of the browser storage and the address", async () => {
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const { user } = await open(ON_WITH_7);

    await confirmWithPassword(user, "Create new backup codes");
    await screen.findByText("Aa1Bb-Cc2Dd");

    const traces = JSON.stringify([
      stored.mock.calls,
      { ...window.localStorage },
      { ...window.sessionStorage },
      window.location.href,
      window.history.state,
      document.cookie,
    ]);
    expect(traces).not.toContain("Aa1Bb");
    expect(traces).not.toContain("Password-123");
    stored.mockRestore();
  });
});

describe("TwoFactorSection next to the password form", () => {
  it("gives its password field an id of its own", async () => {
    await open(OFF);

    expect(screen.getByLabelText("Current password").id).not.toBe("");
    expect(screen.getByLabelText("Current password").id).not.toBe(
      "currentPassword",
    );
  });
});

describe("the auth.two-factor contribution", () => {
  it("loads this section", async () => {
    const contribution = slots.find(({ id }) => id === "auth.two-factor");

    expect(await contribution?.component()).toMatchObject({
      default: TwoFactorSection,
    });
  });
});
