import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/send-quote-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.sendQuote,
);
vi.mock(
  "../../services/commands/create-link-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.createLink,
);
vi.mock(
  "../../services/commands/close-links-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.closeLinks,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { SendingCard } from "../sending-card";
import {
  answerLater,
  button,
  CHANGED,
  commands,
  CONNECTION_TEXT,
  OLD_VERSION,
  ORGANIZATION_ID,
  openWithRefresh,
  prepareBrowser,
  refresh,
  region,
  resetQuotesUi,
  toast,
  type AppOptions,
  type User,
} from "./quotes-ui-fixture";

const VERSION_ID = "0190a000-0000-7000-8000-000000000101";
const URL = "https://app.example.com/shared/quotes/first";
const OTHER_URL = "https://app.example.com/shared/quotes/second";
const SEND = "Send the quote";
const ANOTHER = "Make another link";
const STOP = "Close every link";
const SEND_QUESTION = "Send quote Q/1/2027?";
const STOP_QUESTION = "Close every link to this quote?";

const shown = { isSent: false };

function openCard(isSent: boolean, options: AppOptions = {}): User {
  shown.isSent = isSent;
  return openWithRefresh(
    () => (
      <SendingCard
        number="Q/1/2027"
        versionId={VERSION_ID}
        version={OLD_VERSION}
        isSent={shown.isSent}
      />
    ),
    options,
  );
}

async function agree(question: string): Promise<void> {
  const dialog = await findQuestion(question);
  const [yes] = within(dialog)
    .getAllByRole("button")
    .filter(({ textContent }) => textContent !== "Cancel");
  await answerQuestion(question, yes?.textContent ?? "");
}

function addressShown(): string | null {
  return (
    screen
      .queryByRole("textbox", { name: "Address of the link" })
      ?.getAttribute("value") ?? null
  );
}

function isSomewhere(text: string): boolean {
  return (
    screen.queryAllByText(text).length > 0 ||
    toast.error.mock.calls.some(([said]) => said === text)
  );
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetQuotesUi();
  commands.sendQuote.mockImplementation(async () => {
    shown.isSent = true;
    return { success: true, data: { url: URL } };
  });
  commands.createLink.mockResolvedValue({
    success: true,
    data: { url: OTHER_URL },
  });
  commands.closeLinks.mockResolvedValue({ success: true, data: { closed: 2 } });
});

describe("the card of a quote that is ready to send", () => {
  it.each([
    [
      "en",
      "Link for the customer",
      "The quote is ready. After sending you get a link for the customer, and this version can no longer be changed.",
      "Send the quote",
    ],
    [
      "pl",
      "Link dla klienta",
      "Oferta jest gotowa. Po wysłaniu pojawi się link dla klienta, a tej wersji nie będzie można już zmienić.",
      "Wyślij ofertę",
    ],
  ] as const)(
    "says in %s what sending does, and has one button",
    (locale, title, hint, name) => {
      openCard(false, { locale });

      expect(region(title)).toHaveTextContent(hint);
      expect(
        screen.getAllByRole("button").map(({ textContent }) => textContent),
      ).toEqual([name]);
      expect(screen.queryByRole("textbox")).toBeNull();
    },
  );

  it("asks first, and sends nothing after Cancel", async () => {
    const user = openCard(false);
    await user.click(button(SEND));

    expect(await findQuestion(SEND_QUESTION)).toHaveAccessibleDescription(
      "This version can no longer be changed. You get a link, which you send to the customer yourself.",
    );
    expect(commands.sendQuote).not.toHaveBeenCalled();
    await answerQuestion(SEND_QUESTION, "Cancel");

    expect(commands.sendQuote).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(button(SEND)).toBeEnabled();
  });

  it("sends the version that the person sees, and shows the address also after the page loads again", async () => {
    const user = openCard(false);
    await user.click(button(SEND));
    await agree(SEND_QUESTION);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.sendQuote).toHaveBeenCalledOnce();
    expect(commands.sendQuote.mock.calls[0]?.[0]).toEqual({
      versionId: "0190a000-0000-7000-8000-000000000101",
      version: "2027-03-01T10:00:00.123Z",
    });
    await waitFor(() => expect(addressShown()).toBe(URL));
    expect(screen.queryByRole("button", { name: SEND })).toBeNull();
    expect(button(ANOTHER)).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends once after two clicks, and waits for the answer", async () => {
    const answer = answerLater(commands.sendQuote);
    const user = openCard(false);
    await user.click(button(SEND));
    await agree(SEND_QUESTION);
    await waitFor(() => expect(commands.sendQuote).toHaveBeenCalledOnce());

    await user.click(button(SEND));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(commands.sendQuote).toHaveBeenCalledOnce();
    await answer({ success: true, data: { url: URL } });
    await waitFor(() => expect(addressShown()).toBe(URL));
  });
});

describe("a quote that was not sent", () => {
  it.each([
    {
      success: false,
      code: "quotes.validity-ended",
      error: "The last valid day has passed. Change the day first",
    },
    {
      success: false,
      code: "workflows.status-changed",
      error: "The status has changed in the meantime. Check it and try again",
    },
    {
      success: false,
      code: "contacts.company-not-found",
      error: "There is no such company",
    },
    CHANGED,
  ])("says why and has no address: $code", async (refusal) => {
    commands.sendQuote.mockResolvedValueOnce(refusal);
    const user = openCard(false);
    await user.click(button(SEND));
    await agree(SEND_QUESTION);

    await waitFor(() => expect(isSomewhere(refusal.error)).toBe(true));
    expect(addressShown()).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says that the connection was lost, and can be sent again", async () => {
    commands.sendQuote.mockRejectedValueOnce(new Error("offline"));
    const user = openCard(false);
    await user.click(button(SEND));
    await agree(SEND_QUESTION);
    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );

    await user.click(button(SEND));
    await agree(SEND_QUESTION);

    await waitFor(() => expect(addressShown()).toBe(URL));
  });
});

describe("the card of a sent quote", () => {
  it.each([
    [
      "en",
      "Link for the customer",
      "The address of a link is shown only once. When you lost it, make another one.",
      ["Close every link", "Make another link"],
    ],
    [
      "pl",
      "Link dla klienta",
      "Adres linku jest pokazywany tylko raz. Jeśli zaginął, utwórz kolejny.",
      ["Utwórz kolejny link", "Zamknij wszystkie linki"],
    ],
  ] as const)(
    "has in %s a way to make a link and to close every one, and not to send",
    (locale, title, hint, names) => {
      openCard(true, { locale });

      expect(region(title)).toHaveTextContent(hint);
      expect(
        screen
          .getAllByRole("button")
          .map(({ textContent }) => textContent)
          .toSorted(),
      ).toEqual(names);
      expect(addressShown()).toBeNull();
    },
  );

  it("makes another link and shows its address", async () => {
    const user = openCard(true);

    await user.click(button(ANOTHER));

    await waitFor(() => expect(addressShown()).toBe(OTHER_URL));
    expect(commands.createLink).toHaveBeenCalledOnce();
    expect(commands.createLink.mock.calls[0]?.[0]).toEqual({
      versionId: "0190a000-0000-7000-8000-000000000101",
    });
    expect(commands.sendQuote).not.toHaveBeenCalled();
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it("says why another link was not made", async () => {
    commands.createLink.mockResolvedValueOnce({
      success: false,
      code: "share-links.too-many",
      error:
        "This record already has 10 working links. Close one of them first",
    });
    const user = openCard(true);

    await user.click(button(ANOTHER));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This record already has 10 working links. Close one of them first"],
      ]),
    );
    expect(addressShown()).toBeNull();
  });

  it("closes every link only after a question, and says so", async () => {
    const user = openCard(true);
    await user.click(button(STOP));
    expect(await findQuestion(STOP_QUESTION)).toHaveAccessibleDescription(
      "The customer can no longer open the quote. You can make a new link later.",
    );
    await answerQuestion(STOP_QUESTION, "Cancel");
    expect(commands.closeLinks).not.toHaveBeenCalled();

    await user.click(button(STOP));
    await agree(STOP_QUESTION);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.closeLinks).toHaveBeenCalledOnce();
    expect(commands.closeLinks.mock.calls[0]?.[0]).toEqual({
      versionId: "0190a000-0000-7000-8000-000000000101",
    });
    expect(toast.success.mock.calls).toEqual([["Links closed"]]);
  });

  it("no longer shows an address that was just closed", async () => {
    const user = openCard(true);
    await user.click(button(ANOTHER));
    await waitFor(() => expect(addressShown()).toBe(OTHER_URL));

    await user.click(button(STOP));
    await agree(STOP_QUESTION);

    await waitFor(() => expect(addressShown()).toBeNull());
  });
});

describe("the card in service mode", () => {
  it.each([
    [false, SEND, SEND_QUESTION, commands.sendQuote],
    [true, ANOTHER, null, commands.createLink],
    [true, STOP, STOP_QUESTION, commands.closeLinks],
  ])(
    "asks for the confirmation (sent: %s, %s)",
    async (isSent, name, question, command) => {
      const user = openCard(isSent, { serviceMode: true });
      await user.click(button(name));
      if (question !== null) {
        await agree(question);
      }
      await answerQuestion("Service mode", "Cancel");
      expect(command).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();

      await waitFor(() =>
        expect(button(name)).not.toHaveAttribute("aria-disabled", "true"),
      );
      await user.click(button(name));
      if (question !== null) {
        await agree(question);
      }
      await answerQuestion("Service mode", "Change");

      await waitFor(() => expect(command).toHaveBeenCalledOnce());
      expect(command.mock.calls[0]?.[1]).toEqual({
        serviceModeConfirmed: true,
        organizationId: ORGANIZATION_ID,
      });
    },
  );
});
