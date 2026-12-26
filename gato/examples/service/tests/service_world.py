import base64
import hashlib
import hmac
import json
import socket
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import uvicorn

ACME = "0190a000-0000-7000-8000-000000000001"
USER = "0190a000-0000-7000-8000-000000000002"
SECRET = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE="
OLD_SECRET = "whsec_AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI="

LINK_TOKEN = "link-token-never-log-me"
LINK_SIGNATURE = "link-signature-never-log-me"
LINK_TARGET = f"/api/storage/links/{LINK_TOKEN}?X-Amz-Signature={LINK_SIGNATURE}"


@contextmanager
def running(app) -> Iterator[str]:
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    config = uvicorn.Config(app, log_config=None, timeout_graceful_shutdown=1)
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, args=([listener],), daemon=True)
    thread.start()
    deadline = time.monotonic() + 5
    while not server.started:
        if not thread.is_alive() or time.monotonic() > deadline:
            raise RuntimeError("the test server did not start")
        time.sleep(0.005)
    try:
        yield f"http://127.0.0.1:{listener.getsockname()[1]}"
    finally:
        server.should_exit = True
        thread.join(5)


def user_context(**changes) -> dict:
    return {
        "v": 1,
        "service": "reports",
        "organizationId": ACME,
        "actor": {"type": "user", "userId": USER},
        "serviceMode": False,
        "impersonatedBy": None,
        **changes,
    }


def encoded(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def signature(secret: str, webhook_id: str, timestamp: str, text: bytes) -> str:
    key = base64.b64decode(secret.removeprefix("whsec_"))
    signed = f"{webhook_id}.{timestamp}.".encode() + text
    return "v1," + base64.b64encode(hmac.digest(key, signed, "sha256")).decode()


# Written apart from gato_auth.signed_text, so a mistake there cannot sign itself.
def signed_headers(
    method: str,
    target: str,
    body: bytes = b"",
    *,
    context: str | dict | None = None,
    key: str | None = None,
    secrets: tuple[str, ...] = (SECRET,),
    seconds_from_now: int = 0,
) -> dict[str, str]:
    if context is None:
        context = user_context()
    if isinstance(context, dict):
        context = encoded(json.dumps(context).encode())
    webhook_id = str(uuid.uuid4())
    timestamp = str(int(time.time()) + seconds_from_now)
    text = (
        f"gato-service-v1\n{method}\n{target}\n{context}\n{key or ''}\n"
        f"{hashlib.sha256(body).hexdigest()}"
    ).encode()
    headers = {
        "webhook-id": webhook_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": " ".join(
            signature(secret, webhook_id, timestamp, text) for secret in secrets
        ),
        "gato-context": context,
        "content-type": "application/json",
    }
    return headers if key is None else {**headers, "idempotency-key": key}


def send(url: str, method: str, target: str, body: bytes = b"", **signing):
    headers = signed_headers(method, target, body, **signing)
    return httpx.request(method, url + target, content=body, headers=headers)


def eventually(is_true: Callable[[], bool], seconds: float = 2) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if is_true():
            return True
        time.sleep(0.01)
    return is_true()


class FileServer:
    """A storage that answers exactly what a test tells it to, also when that is wrong."""

    def __init__(self) -> None:
        self.requests: list[dict] = []
        self.reply()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_GET(self) -> None:
                length = int(self.headers.get("content-length") or 0)
                outer.requests.append(
                    {
                        "method": self.command,
                        "target": self.path,
                        "headers": [(k.lower(), v) for k, v in self.headers.items()],
                        "body": self.rfile.read(length),
                    }
                )
                self.close_connection = True
                try:
                    outer.answer(self)
                except OSError:
                    # The client may leave as soon as it has seen enough.
                    pass

            do_PUT = do_GET

            def log_message(self, *args) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(
            target=self.server.serve_forever, args=(0.01,), daemon=True
        ).start()

    def reply(
        self,
        status: int = 200,
        body: bytes = b"",
        *,
        declared: int | None = -1,
        headers: dict[str, str] | None = None,
    ) -> None:
        """declared: the Content-Length to claim; None sends no such header."""
        length = len(body) if declared == -1 else declared

        def answer(handler: BaseHTTPRequestHandler) -> None:
            handler.send_response(status)
            for name, value in (headers or {}).items():
                handler.send_header(name, value)
            if length is not None:
                handler.send_header("Content-Length", str(length))
            handler.send_header("Connection", "close")
            handler.end_headers()
            handler.wfile.write(body)

        self.answer = answer

    def read_link(self, **changes) -> dict:
        return {
            "method": "GET",
            "url": self.url + LINK_TARGET,
            "headers": {},
            "expiresAt": "2026-12-25T12:15:00.000Z",
            **changes,
        }

    def write_link(self, **changes) -> dict:
        return {
            "method": "PUT",
            "url": self.url + LINK_TARGET,
            "headers": {"Content-Type": "text/csv", "If-None-Match": "*"},
            "expiresAt": "2026-12-25T12:15:00.000Z",
            **changes,
        }

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
