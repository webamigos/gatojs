import base64
import hashlib
import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from standardwebhooks import Webhook, WebhookVerificationError
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect, Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

MAX_BODY_BYTES = 1_048_576

logger = logging.getLogger("gato_auth")


class Refused(Exception):
    """The request does not come from GatoJS, or is not meant for this service."""


@dataclass(frozen=True)
class GatoCall:
    organization_id: str
    user_id: str | None
    service_mode: bool
    impersonated_by: str | None
    idempotency_key: str | None
    fingerprint: str


class UserActor(BaseModel):
    type: Literal["user"]
    userId: str = Field(min_length=1)


class SystemActor(BaseModel):
    type: Literal["system"]


class Context(BaseModel):
    """The content of the gato-context header."""

    # Strict: "false" is not False, and 1 is not an id.
    model_config = ConfigDict(strict=True)

    v: int
    service: str
    organizationId: str | None = Field(min_length=1)
    actor: UserActor | SystemActor
    serviceMode: bool
    impersonatedBy: str | None = None


def request_target(path: bytes, query: bytes) -> bytes:
    return path + b"?" + query if query else path


def signed_text(
    method: str, target: bytes, context: str, key: str | None, body: bytes
) -> bytes:
    return b"\n".join(
        [
            b"gato-service-v1",
            method.encode(),
            target,
            context.encode(),
            (key or "").encode(),
            hashlib.sha256(body).hexdigest().encode(),
        ]
    )


def read_context(header: str) -> Context:
    padding = "=" * (-len(header) % 4)
    try:
        return Context.model_validate_json(base64.urlsafe_b64decode(header + padding))
    except ValueError as error:
        # The error itself quotes the header, so it stays out of the log.
        raise Refused("malformed gato-context") from error


def verify(scope: Scope, body: bytes, webhook: Webhook, service: str) -> GatoCall:
    headers = Request(scope).headers
    header = headers.get("gato-context")
    key = headers.get("idempotency-key")
    path = scope.get("raw_path")
    if not path:
        raise Refused("the server does not provide raw_path")
    if header is None:
        raise Refused("no gato-context header")

    target = request_target(path, scope["query_string"])
    text = signed_text(scope["method"], target, header, key, body)
    try:
        webhook.verify(text, dict(headers), json_parse=False)
    except WebhookVerificationError as error:
        raise Refused(str(error)) from error

    # Only now is the content of the header known to come from GatoJS.
    context = read_context(header)
    if context.v != 1:
        raise Refused("unknown version of gato-context")
    if context.service != service:
        raise Refused("signed for another service")
    if context.organizationId is None:
        raise Refused("this service has no system calls")

    actor = context.actor
    operation = b"\n".join([scope["method"].encode(), target, body])
    return GatoCall(
        organization_id=context.organizationId,
        user_id=actor.userId if isinstance(actor, UserActor) else None,
        service_mode=context.serviceMode,
        impersonated_by=context.impersonatedBy,
        idempotency_key=key,
        fingerprint=hashlib.sha256(operation).hexdigest(),
    )


def error_response(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code}}, status_code=status)


class GatoAuth:
    """Middleware, so a route that is added later is protected too."""

    def __init__(
        self,
        app: ASGIApp,
        service: str,
        webhook: Webhook,
        remember: Callable[[str], bool],
    ) -> None:
        self.app = app
        self.service = service
        self.webhook = webhook
        self.remember = remember

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "lifespan":
            await self.app(scope, receive, send)
            return
        if scope["type"] != "http":
            await send({"type": "websocket.close", "code": 1008})
            return

        request = Request(scope, receive)
        body = b""
        try:
            async for chunk in request.stream():
                body += chunk
                if len(body) > MAX_BODY_BYTES:
                    await error_response(413, "body-too-large")(scope, receive, send)
                    return
        except ClientDisconnect:
            return

        try:
            call = verify(scope, body, self.webhook, self.service)
            webhook_id = request.headers["webhook-id"]
            if not await run_in_threadpool(self.remember, webhook_id):
                raise Refused("this webhook-id was already used")
        except Refused as reason:
            logger.warning("Refused a request: %s", reason)
            await error_response(401, "unauthorized")(scope, receive, send)
            return

        scope["gato"] = call
        body_sent = False

        async def replay_body() -> Message:
            nonlocal body_sent
            if body_sent:
                return await receive()
            body_sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        await self.app(scope, replay_body, send)


def gato_call(request: Request) -> GatoCall:
    return request.scope["gato"]
