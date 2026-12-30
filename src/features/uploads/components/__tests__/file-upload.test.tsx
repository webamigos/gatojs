import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import plAppMessages from "@/app/messages/pl.json";
import plUploadsMessages from "@/features/uploads/i18n/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import type { UploadResponse } from "../../contracts/upload.types";
import { FileUpload, type UploadedOptions } from "../file-upload";
import { FakeXmlHttpRequest } from "./fake-xml-http-request";

const onUploaded =
  vi.fn<(upload: UploadResponse, options: UploadedOptions) => void>();

const CREATED: UploadResponse = {
  id: "upl-1",
  url: "/api/uploads/upl-1",
  fileName: "logo.png",
  mimeType: "image/png",
  size: 4,
};

const requests = FakeXmlHttpRequest.requests;

async function nextRequest(position = 0): Promise<FakeXmlHttpRequest> {
  await waitFor(() => expect(requests.length).toBeGreaterThan(position));
  return requests[position]!;
}

async function answerNext(status: number, body: unknown, position = 0) {
  const request = await nextRequest(position);
  act(() => request.answer(status, body));
}

function pngFile() {
  return new File([new Uint8Array([1, 2, 3, 4])], "logo.png", {
    type: "image/png",
  });
}

function renderUpload({
  active = false,
  accept,
}: {
  active?: boolean;
  accept?: string;
} = {}) {
  return render(
    <TestIntlProvider
      locale="pl"
      messages={{ ...plAppMessages, uploads: plUploadsMessages }}
    >
      <ServiceModeProvider
        active={active}
        organizationId="org-7"
        organizationName="Acme Sp. z o.o."
      >
        <FileUpload purpose="avatar" accept={accept} onUploaded={onUploaded} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

function fileInput(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("Brak pola pliku");
  }
  return input;
}

async function findConfirmationDialog() {
  const heading = await screen.findByText("Tryb serwisowy");
  const dialog = heading.closest('[role="alertdialog"],[role="dialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error("Brak okna potwierdzenia");
  }
  return within(dialog);
}

describe("FileUpload", () => {
  beforeEach(() => {
    requests.length = 0;
    vi.stubGlobal("XMLHttpRequest", FakeXmlHttpRequest);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("przekazuje atrybut accept do pola pliku", () => {
    const { container } = renderUpload({ accept: "image/png,image/jpeg" });

    expect(fileInput(container)).toHaveAttribute(
      "accept",
      "image/png,image/jpeg",
    );
  });

  it("wybór pliku wysyła POST /api/uploads/raw z plikiem jako ciałem, purpose w adresie i nazwą w nagłówku, bez potwierdzenia poza trybem serwisowym", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();
    const file = pngFile();

    await user.upload(fileInput(container), file);

    const request = await nextRequest();
    expect(requests).toHaveLength(1);
    expect(request.method).toBe("POST");
    expect(request.url).toBe("/api/uploads/raw?purpose=avatar");
    expect(request.body).toBe(file);
    expect(Object.fromEntries(request.requestHeaders)).toEqual({
      "content-type": "application/octet-stream",
      "x-file-name": "logo.png",
    });
  });

  it("odpowiedź 201 woła onUploaded z odpowiedzią serwera i pokazuje podgląd obrazu", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());
    await answerNext(201, CREATED);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(onUploaded).toHaveBeenCalledWith(CREATED, {
      confirmation: undefined,
    });
    const preview = await screen.findByRole("img");
    expect(preview).toHaveAttribute("src", "/api/uploads/upl-1");
  });

  it("has the classes that keep the preview of an image from stretching", async () => {
    const { container } = renderUpload();

    await userEvent.setup().upload(fileInput(container), pngFile());
    await answerNext(201, CREATED);

    expect(await screen.findByRole("img")).toHaveClass(
      "self-start",
      "max-w-full",
    );
  });

  it("w trybie serwisowym nie wysyła żądania przed decyzją w oknie", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload({ active: true });

    await user.upload(fileInput(container), pngFile());

    await findConfirmationDialog();
    expect(requests).toHaveLength(0);
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it("w trybie serwisowym „Zmień” dołącza nagłówek x-service-mode-confirmation z JSON aktywnej organizacji", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload({ active: true });

    await user.upload(fileInput(container), pngFile());
    const dialog = await findConfirmationDialog();
    await user.click(dialog.getByRole("button", { name: "Zmień" }));

    const request = await nextRequest();
    expect(Object.fromEntries(request.requestHeaders)).toEqual({
      "content-type": "application/octet-stream",
      "x-file-name": "logo.png",
      "x-service-mode-confirmation":
        '{"serviceModeConfirmed":true,"organizationId":"org-7"}',
    });
    expect(request.url).toBe("/api/uploads/raw?purpose=avatar");
    await answerNext(201, CREATED);
    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith(CREATED, {
        confirmation: { serviceModeConfirmed: true, organizationId: "org-7" },
      }),
    );
  });

  it("w trybie serwisowym „Anuluj” nie wysyła żądania i nie woła onUploaded", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload({ active: true });

    await user.upload(fileInput(container), pngFile());
    const dialog = await findConfirmationDialog();
    await user.click(dialog.getByRole("button", { name: "Anuluj" }));

    await waitFor(() =>
      expect(screen.queryByText("Tryb serwisowy")).not.toBeInTheDocument(),
    );
    expect(requests).toHaveLength(0);
    expect(onUploaded).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("odpowiedź 413 pokazuje komunikat o zbyt dużym pliku i nie woła onUploaded", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());
    await answerNext(413, { error: "too_large" });

    expect(await screen.findByText("Plik jest za duży")).toBeInTheDocument();
    expect(onUploaded).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("odpowiedź 415 pokazuje komunikat o nieobsługiwanym typie i nie woła onUploaded", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());
    await answerNext(415, { error: "unsupported_type" });

    expect(
      await screen.findByText("Nieobsługiwany typ pliku"),
    ).toBeInTheDocument();
    expect(onUploaded).not.toHaveBeenCalled();
    expect(screen.queryByText("Plik jest za duży")).not.toBeInTheDocument();
  });

  it("odpowiedź 413 i 415 dają różne komunikaty", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());
    await answerNext(413, { error: "too_large" });

    await screen.findByText("Plik jest za duży");
    expect(
      screen.queryByText("Nieobsługiwany typ pliku"),
    ).not.toBeInTheDocument();
  });

  it("awaria sieci nie woła onUploaded", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());

    const request = await nextRequest();
    act(() => request.breakConnection());
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it("błąd 401 nie woła onUploaded i nie pokazuje podglądu", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());
    await answerNext(401, { error: "unauthorized" });

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(onUploaded).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("po błędzie kolejny udany wybór pliku woła onUploaded i czyści komunikat", async () => {
    const user = userEvent.setup();
    const { container } = renderUpload();

    await user.upload(fileInput(container), pngFile());
    await answerNext(413, { error: "too_large" });
    await screen.findByText("Plik jest za duży");
    await user.upload(fileInput(container), pngFile());
    await answerNext(201, CREATED, 1);

    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith(CREATED, {
        confirmation: undefined,
      }),
    );
    expect(screen.queryByText("Plik jest za duży")).not.toBeInTheDocument();
    expect(requests).toHaveLength(2);
  });
});
