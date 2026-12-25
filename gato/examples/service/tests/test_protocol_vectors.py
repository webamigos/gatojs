import json
from pathlib import Path

import httpx
import pytest
import time_machine
from service_world import running, signature
from test_auth import app_with

VECTORS = json.loads(
    (Path(__file__).parents[1] / "protocol-vectors.json").read_text("utf-8")
)
BY_NAME = {vector["name"]: vector for vector in VECTORS}
UNAUTHORIZED = {"error": {"code": "unauthorized"}}

each_vector = pytest.mark.parametrize("vector", VECTORS, ids=lambda v: v["name"])


def status_and_body(vector: dict, secret: str, now: int) -> tuple[int, dict]:
    request = vector["request"]
    with running(app_with(secret)) as url, time_machine.travel(now):
        answer = httpx.request(
            request["method"],
            url + request["target"],
            content=request["body"].encode(),
            headers=request["headers"],
        )
    return answer.status_code, answer.json()


def test_there_is_a_vector_for_every_case_and_the_simplest_is_first():
    assert [(vector["name"], vector["expected"]) for vector in VECTORS] == [
        ("empty body", "accepted"),
        ("non-ASCII text in the body", "accepted"),
        ("encoded slash in the path", "accepted"),
        ("query with a repeated name", "accepted"),
        ("with an idempotency key", "accepted"),
        ("without an idempotency key", "accepted"),
        ("second secret during rotation", "accepted"),
        ("system call of a job", "accepted"),
        ("changed body", "refused"),
        ("changed method", "refused"),
        ("signed for another service", "refused"),
        ("timestamp 301 seconds old", "refused"),
        ("unknown context version", "refused"),
    ]


@each_vector
def test_the_example_answers_a_vector_as_expected(vector):
    status, body = status_and_body(vector, vector["secret"], vector["now"])
    if vector["expected"] == "accepted":
        assert status == 200
        assert body["organization"] == "0190a000-0000-7000-8000-000000000001"
        assert body["bytes"] == len(vector["request"]["body"].encode())
    else:
        assert (status, body) == (401, UNAUTHORIZED)


def test_a_service_that_still_has_the_previous_secret_accepts_the_rotation():
    vector = BY_NAME["second secret during rotation"]
    status, _ = status_and_body(vector, vector["previousSecret"], vector["now"])
    assert status == 200


def test_the_old_vector_is_refused_only_because_of_its_last_second():
    vector = BY_NAME["timestamp 301 seconds old"]
    status, _ = status_and_body(vector, vector["secret"], 1797929999)
    assert status == 200


# A refused vector with a broken signature would be refused for the wrong reason.
@each_vector
def test_the_signatures_of_a_vector_are_made_from_its_signed_text(vector):
    headers = vector["request"]["headers"]
    secrets = [vector["secret"]]
    if "previousSecret" in vector:
        secrets.append(vector["previousSecret"])
    assert headers["webhook-signature"].split(" ") == [
        signature(
            secret,
            headers["webhook-id"],
            headers["webhook-timestamp"],
            vector["signedText"].encode(),
        )
        for secret in secrets
    ]


@pytest.mark.parametrize(
    ("name", "method", "target", "key", "body_hash"),
    [
        (
            "changed body",
            "POST",
            "/v1/payments",
            "payment-1",
            "4d4bbe59c6aad22442cde199a6a8a5f034405fcd78fb5a81c24ef249de1c45f1",
        ),
        (
            "changed method",
            "GET",
            "/v1/reports/7",
            "",
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        ),
    ],
)
def test_the_signed_text_of_a_changed_request_is_what_the_caller_signed(
    name, method, target, key, body_hash
):
    vector = BY_NAME[name]
    context = vector["request"]["headers"]["gato-context"]
    assert vector["signedText"].split("\n") == [
        "gato-service-v1",
        method,
        target,
        context,
        key,
        body_hash,
    ]


def test_every_vector_has_its_own_webhook_id():
    ids = {vector["request"]["headers"]["webhook-id"] for vector in VECTORS}
    assert len(ids) == 13
