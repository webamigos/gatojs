type Listener = ((event: Event) => void) | null;

class HandlerTarget extends EventTarget {
  onprogress: Listener = null;
  onload: Listener = null;
  onloadend: Listener = null;
  onerror: Listener = null;
  onabort: Listener = null;
  onreadystatechange: Listener = null;

  emit(event: Event): void {
    const handler = this[`on${event.type}` as "onload"];
    handler?.call(this, event);
    this.dispatchEvent(event);
  }
}

const DONE = 4;

export class FakeXmlHttpRequest extends HandlerTarget {
  static readonly requests: FakeXmlHttpRequest[] = [];

  readonly upload = new HandlerTarget();
  readonly requestHeaders = new Headers();
  method = "";
  url = "";
  body: unknown = undefined;
  sent = false;
  aborted = false;
  readyState = 0;
  status = 0;
  responseText = "";
  responseType = "";

  get response(): unknown {
    if (this.responseType !== "json") {
      return this.responseText;
    }
    try {
      return JSON.parse(this.responseText);
    } catch {
      return null;
    }
  }

  open(method: string, url: string | URL): void {
    this.method = method;
    this.url = String(url);
    this.readyState = 1;
  }

  setRequestHeader(name: string, value: string): void {
    this.requestHeaders.append(name, value);
  }

  send(body: unknown): void {
    this.body = body;
    this.sent = true;
    FakeXmlHttpRequest.requests.push(this);
  }

  abort(): void {
    if (this.sent && this.readyState !== DONE) {
      this.aborted = true;
      this.finish("abort");
    }
  }

  progress(loaded: number, total: number): void {
    this.upload.emit(
      new ProgressEvent("progress", { lengthComputable: true, loaded, total }),
    );
  }

  answer(status: number, body: unknown): void {
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.upload.emit(new ProgressEvent("load"));
    this.finish("load");
  }

  breakConnection(): void {
    this.finish("error");
  }

  private finish(type: "abort" | "error" | "load"): void {
    this.readyState = DONE;
    this.emit(new Event("readystatechange"));
    if (type !== "load") {
      this.upload.emit(new ProgressEvent(type));
    }
    this.emit(new ProgressEvent(type));
    this.emit(new ProgressEvent("loadend"));
  }
}
