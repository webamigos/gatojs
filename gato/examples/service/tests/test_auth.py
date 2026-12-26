import asyncio
import json
import logging

import httpx
import pytest
import time_machine
from gato_auth import GatoAuth, Refused, gato_call, verify
from service_world import (
    ACME,
    OLD_SECRET,
    SECRET,
    USER,
    encoded,
    running,
    send,
    signed_headers,
    user_context,
)
from standardwebhooks import Webhook
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

TARGET = "/v1/reports?tag=a&tag=b"
BODY = b'{"title":"Sales"}'
UNAUTHORIZED = {"error": {"code": "unauthorized"}}

VECTOR_BODY = '{"title":"Zażółć","year":2026}'.encode()
VECTOR_SCOPE = {
    "type": "http",
    "method": "POST",
    "raw_path": b"/api/v1/reports/%C5%82%C3%B3d%C5%BA%201",
    "query_string": b"tag=x+y&tag=z",
    "headers": [
        (b"webhook-id", b"0190a000-0000-7000-8000-00000000000a"),
        (b"webhook-timestamp", b"1797930000"),
        (b"webhook-signature", b"v1,HlcB/FGn8wO9Ao3sIdHYOOFgntXksKc6RgipBzwb3Rc="),
        (b"idempotency-key", b"create-report-1"),
        (
            b"gato-context",
            b"eyJ2IjoxLCJzZXJ2aWNlIjoicmVwb3J0cyIsIm9yZ2FuaXphdGlvbklkIjoiMDE5MGEw"
            b"MDAtMDAwMC03MDAwLTgwMDAtMDAwMDAwMDAwMDAxIiwiYWN0b3IiOnsidHlwZSI6InVz"
            b"ZXIiLCJ1c2VySWQiOiIwMTkwYTAwMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDAwMDIi"
            b"fSwic2VydmljZU1vZGUiOmZhbHNlLCJpbXBlcnNvbmF0ZWRCeSI6bnVsbH0",
        ),
    ],
}


def app_with(secret: str) -> GatoAuth:
    seen: set[str] = set()

    def remember(webhook_id: str) -> bool:
        is_new = webhook_id not in seen
        seen.add(webhook_id)
        return is_new

    async def show_call(request) -> JSONResponse:
        call = gato_call(request)
        return JSONResponse(
            {
                "organization": call.organization_id,
                "user": call.user_id,
                "serviceMode": call.service_mode,
                "impersonatedBy": call.impersonated_by,
                "key": call.idempotency_key,
                "bytes": len(await request.body()),
            }
        )

    app = Starlette(
        routes=[Route("/{path:path}", show_call, methods=["GET", "POST", "PUT"])]
    )
    return GatoAuth(app, service="reports", webhook=Webhook(secret), remember=remember)


@pytest.fixture(scope="module")
def service():
    with running(app_with(SECRET)) as url:
        yield url


def assert_refused(answer: httpx.Response) -> None:
    assert (answer.status_code, answer.json()) == (401, UNAUTHORIZED)


def test_accepts_the_request_that_the_typescript_client_signed():
    with time_machine.travel(1797930000, tick=False):
        call = verify(VECTOR_SCOPE, VECTOR_BODY, Webhook(SECRET), "reports")
    assert call.organization_id == "0190a000-0000-7000-8000-000000000001"
    assert call.user_id == "0190a000-0000-7000-8000-000000000002"
    assert call.service_mode is False
    assert call.impersonated_by is None
    assert call.idempotency_key == "create-report-1"


@pytest.mark.parametrize("now", [1797930301, 1797929699])
def test_refuses_the_typescript_request_301_seconds_away_from_its_time(now):
    with time_machine.travel(now, tick=False), pytest.raises(Refused):
        verify(VECTOR_SCOPE, VECTOR_BODY, Webhook(SECRET), "reports")


def test_gives_the_app_the_caller_and_the_whole_body(service):
    context = user_context(serviceMode=True, impersonatedBy="support-1")
    answer = send(service, "POST", TARGET, BODY, context=context, key="key-1")
    assert (answer.status_code, answer.json()) == (
        200,
        {
            "organization": ACME,
            "user": USER,
            "serviceMode": True,
            "impersonatedBy": "support-1",
            "key": "key-1",
            "bytes": 17,
        },
    )


def test_accepts_a_job_without_a_user_or_a_note_about_impersonation(service):
    context = {
        "v": 1,
        "service": "reports",
        "organizationId": ACME,
        "actor": {"type": "system"},
        "serviceMode": False,
    }
    answer = send(service, "GET", "/v1/reports", context=context)
    assert (answer.status_code, answer.json()["user"]) == (200, None)


@pytest.mark.parametrize(
    "name", ["webhook-id", "webhook-timestamp", "webhook-signature", "gato-context"]
)
def test_refuses_a_request_without_one_of_the_headers(service, name):
    headers = signed_headers("POST", TARGET, BODY)
    del headers[name]
    assert_refused(httpx.post(service + TARGET, content=BODY, headers=headers))


@pytest.mark.parametrize(
    ("method", "target", "body"),
    [
        ("POST", TARGET, b'{"title":"Salez"}'),
        ("POST", TARGET, b'{"title":"Sales"} '),
        ("POST", TARGET, b""),
        ("PUT", TARGET, BODY),
        ("POST", "/v1/report?tag=a&tag=b", BODY),
        ("POST", "/v1/reports?tag=b&tag=a", BODY),
        ("POST", "/v1/reports", BODY),
    ],
    ids=["byte", "longer", "no-body", "method", "path", "query", "no-query"],
)
def test_refuses_a_request_that_was_changed_on_the_way(service, method, target, body):
    headers = signed_headers("POST", TARGET, BODY, key="key-1")
    assert_refused(
        httpx.request(method, service + target, content=body, headers=headers)
    )


@pytest.mark.parametrize(
    "change",
    [
        {"gato-context": encoded(json.dumps(user_context(serviceMode=True)).encode())},
        {"idempotency-key": "key-2"},
        {"idempotency-key": ""},
        {"webhook-id": "0190a000-0000-7000-8000-0000000000ff"},
    ],
    ids=["context", "key", "no-key", "id"],
)
def test_refuses_a_signed_header_that_was_changed(service, change):
    headers = signed_headers("POST", TARGET, BODY, key="key-1") | change
    assert_refused(httpx.post(service + TARGET, content=BODY, headers=headers))


def test_a_signature_is_valid_for_five_minutes_in_both_directions(service):
    recent = send(service, "GET", TARGET, seconds_from_now=-290)
    assert recent.status_code == 200
    assert_refused(send(service, "GET", TARGET, seconds_from_now=-302))
    assert_refused(send(service, "GET", TARGET, seconds_from_now=310))


@pytest.mark.parametrize(
    "timestamp", ["nan", "inf", "-inf", "1e400", "soon", "99999999999999999999", "-1"]
)
def test_a_timestamp_that_is_not_a_time_is_refused(service, timestamp):
    headers = signed_headers("GET", TARGET) | {"webhook-timestamp": timestamp}
    assert_refused(httpx.get(service + TARGET, headers=headers))


@pytest.mark.parametrize(
    "value", [b"v1", b"v1,", b"v1,%%%", b"v2,AAAA", b"\xb3\xf3d\xbc", b"v1,\xff"]
)
def test_a_damaged_signature_is_refused(service, value):
    headers = [
        (name.encode(), text.encode())
        for name, text in signed_headers("GET", TARGET).items()
        if name != "webhook-signature"
    ]
    headers.append((b"webhook-signature", value))
    assert_refused(httpx.get(service + TARGET, headers=headers))


@pytest.mark.parametrize("known", [SECRET, OLD_SECRET])
@pytest.mark.parametrize("sent", [(SECRET, OLD_SECRET), (OLD_SECRET, SECRET)])
def test_either_of_two_signatures_is_enough_while_the_secret_changes(known, sent):
    with running(app_with(known)) as url:
        assert send(url, "POST", TARGET, BODY, secrets=sent).status_code == 200


def test_refuses_a_signature_by_an_unknown_secret(service):
    assert_refused(send(service, "POST", TARGET, BODY, secrets=(OLD_SECRET,)))


@pytest.mark.parametrize(
    "changes",
    [
        {"service": "billing"},
        {"service": "Reports"},
        {"organizationId": None, "reason": "nightly", "actor": {"type": "system"}},
        {"v": 2},
        {"v": 0},
    ],
    ids=["other-service", "case", "system-call", "newer-version", "older-version"],
)
def test_refuses_a_call_that_is_not_meant_for_it(service, changes):
    assert_refused(send(service, "GET", TARGET, context=user_context(**changes)))


@pytest.mark.parametrize(
    "context",
    [
        "!!!",
        "a",
        "\u00e9",
        encoded(b"\xff\xfe"),
        encoded(b"not json"),
        encoded(b'{"v":1'),
        encoded(b"null"),
        encoded(b"[]"),
        encoded(b"1"),
        encoded(b'"text"'),
        encoded(b"{}"),
    ],
    ids=[
        "not-base64",
        "cut-base64",
        "not-ascii",
        "not-utf8",
        "not-json",
        "cut-json",
        "null",
        "list",
        "number",
        "text",
        "empty-object",
    ],
)
def test_a_signed_context_that_cannot_be_read_is_refused_and_no_crash(service, context):
    headers = [
        (name.encode(), text.encode("latin-1"))
        for name, text in signed_headers("GET", TARGET, context=context).items()
    ]
    assert_refused(httpx.get(service + TARGET, headers=headers))


@pytest.mark.parametrize(
    "name", ["v", "service", "organizationId", "actor", "serviceMode"]
)
def test_a_signed_context_without_a_required_field_is_refused(service, name):
    context = user_context()
    del context[name]
    assert_refused(send(service, "GET", TARGET, context=context))


@pytest.mark.parametrize(
    "changes",
    [
        {"v": "1"},
        {"v": True},
        {"service": ["reports"]},
        {"organizationId": 1},
        {"organizationId": ""},
        {"organizationId": {"id": ACME}},
        {"actor": None},
        {"actor": "user"},
        {"actor": []},
        {"actor": {}},
        {"actor": {"type": "user"}},
        {"actor": {"type": "user", "userId": None}},
        {"actor": {"type": "user", "userId": 7}},
        {"actor": {"type": "robot"}},
        {"serviceMode": "false"},
        {"serviceMode": None},
        {"impersonatedBy": 7},
    ],
    ids=json.dumps,
)
def test_a_signed_context_with_a_field_of_another_kind_is_refused(service, changes):
    assert_refused(send(service, "GET", TARGET, context=user_context(**changes)))


def test_an_unsigned_context_is_refused_before_anybody_reads_it(service):
    headers = signed_headers("GET", TARGET) | {"gato-context": "!!!"}
    assert_refused(httpx.get(service + TARGET, headers=headers))


def test_the_same_request_is_accepted_once(service):
    headers = signed_headers("POST", TARGET, BODY)
    first = httpx.post(service + TARGET, content=BODY, headers=headers)
    assert first.status_code == 200
    assert_refused(httpx.post(service + TARGET, content=BODY, headers=headers))


def test_a_forged_request_does_not_use_up_the_id_of_a_real_one(service):
    headers = signed_headers("POST", TARGET, BODY)
    assert_refused(httpx.post(service + TARGET, content=b"forged", headers=headers))
    real = httpx.post(service + TARGET, content=BODY, headers=headers)
    assert real.status_code == 200


def test_a_body_of_one_mebibyte_is_the_largest(service):
    largest = send(service, "POST", TARGET, b"x" * 1_048_576)
    assert (largest.status_code, largest.json()["bytes"]) == (200, 1_048_576)
    larger = send(service, "POST", TARGET, b"x" * 1_048_577)
    assert (larger.status_code, larger.json()) == (
        413,
        {"error": {"code": "body-too-large"}},
    )


@pytest.mark.parametrize(
    ("sent", "signed"),
    [(b"", b""), (b'{"title":', BODY), (b'{"title":', b'{"title":'), (BODY, BODY)],
    ids=["no-byte", "a-part", "a-signed-part", "all-but-the-end"],
)
def test_a_client_that_leaves_while_it_sends_the_body_gets_no_answer(sent, signed):
    messages = [{"type": "http.request", "body": sent, "more_body": True}]
    happened = []

    async def receive():
        return messages.pop(0) if messages else {"type": "http.disconnect"}

    async def send_message(message):
        happened.append(message["type"])

    async def app(scope, receive, send):
        happened.append("app")

    def remember(webhook_id):
        happened.append("remember")
        return True

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/v1/reports",
        "raw_path": b"/v1/reports",
        "query_string": b"tag=a&tag=b",
        "headers": [
            (name.encode(), text.encode())
            for name, text in signed_headers("POST", TARGET, signed).items()
        ],
    }
    service = GatoAuth(
        app, service="reports", webhook=Webhook(SECRET), remember=remember
    )
    asyncio.run(service(scope, receive, send_message))
    assert happened == []


def test_a_refusal_is_logged_without_the_secret_or_the_signed_headers(service, caplog):
    caplog.set_level(logging.DEBUG, logger="gato_auth")
    headers = signed_headers("GET", TARGET, context=user_context(service="billing"))
    assert_refused(httpx.get(service + TARGET, headers=headers))
    said = [record for record in caplog.records if record.name == "gato_auth"]
    assert [record.levelname for record in said] == ["WARNING"]
    text = caplog.text
    assert SECRET not in text
    assert SECRET.removeprefix("whsec_") not in text
    assert headers["webhook-signature"] not in text
    assert headers["gato-context"] not in text
