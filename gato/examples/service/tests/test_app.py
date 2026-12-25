import json
import logging

import pytest
from service_world import (
    LINK_SIGNATURE,
    LINK_TOKEN,
    SECRET,
    running,
    send,
)


@pytest.fixture(scope="module")
def service():
    from main import app

    with running(app) as url:
        yield url


def convert(url, files, **changes):
    links = {"source": files.read_link(), "result": files.write_link(), **changes}
    body = json.dumps(links).encode()
    return send(url, "POST", "/v1/conversions", body, key="convert-1")


def answers(handler_answers):
    """One answer per request, in the order of the requests."""
    remaining = iter(handler_answers)
    return lambda handler: next(remaining)(handler)


def reply(files, *args, **kwargs):
    files.reply(*args, **kwargs)
    return files.answer


def test_answers_a_signed_call(service):
    body = '{"text":"imię;kwota\\nZażółć;1\\n"}'.encode()
    answer = send(service, "POST", "/v1/previews", body)
    assert (answer.status_code, answer.json()) == (
        200,
        {"text": "imię,kwota\nZażółć,1\n"},
    )


@pytest.mark.parametrize("target", ["/v1/previews", "/v1/conversions", "/v1/no-route"])
def test_every_route_is_behind_the_signature(service, target):
    answer = send(
        service, "POST", target, b"{}", secrets=("whsec_AwMDAwMDAwMDAwMDAwMDAw==",)
    )
    assert (answer.status_code, answer.json()) == (
        401,
        {"error": {"code": "unauthorized"}},
    )


def test_errors_of_the_framework_have_the_format_of_the_client(service):
    unknown = send(service, "GET", "/v1/no-route")
    assert (unknown.status_code, unknown.json()) == (
        404,
        {"error": {"code": "not-found"}},
    )
    invalid = send(service, "POST", "/v1/previews", b'{"text":7}')
    assert (invalid.status_code, invalid.json()) == (
        422,
        {"error": {"code": "invalid-input"}},
    )


def test_converts_a_file_from_link_to_link(service, files, caplog):
    caplog.set_level(logging.DEBUG)
    files.answer = answers(
        [reply(files, body="imię;kwota\nZażółć;1\n".encode()), reply(files)]
    )
    answer = convert(service, files)
    assert answer.status_code == 200
    assert [json.loads(line) for line in answer.content.split(b"\n") if line] == [
        {"event": {"step": "downloaded"}},
        {"event": {"step": "converted"}},
        {"result": {"rows": 2}},
    ]
    download, upload = files.requests
    assert (download["method"], upload["method"]) == ("GET", "PUT")
    assert upload["body"] == "imię,kwota\nZażółć,1\n".encode()
    assert ("if-none-match", "*") in upload["headers"]
    for secret in (LINK_TOKEN, LINK_SIGNATURE, SECRET.removeprefix("whsec_")):
        assert secret not in caplog.text


def test_a_source_over_the_limit_is_an_error_with_a_name(service, files, monkeypatch):
    monkeypatch.setattr("main.MAX_SOURCE_BYTES", 10)
    files.reply(body=b"0123456789x")
    answer = convert(service, files)
    assert answer.status_code == 200
    assert answer.content == b'{"error":{"code":"input-too-large"}}\n'
    assert [request["method"] for request in files.requests] == ["GET"]


def test_an_expired_link_lets_the_job_try_again_with_new_links(service, files, caplog):
    files.reply(403)
    answer = convert(service, files)
    assert answer.status_code == 200
    assert answer.content == b'{"error":{"code":"internal"}}\n'
    assert "403" in caplog.text
    assert LINK_TOKEN not in caplog.text


def test_a_malformed_link_is_refused_without_repeating_it(service, files, caplog):
    caplog.set_level(logging.DEBUG)
    answer = convert(service, files, result={"url": files.read_link()["url"]})
    assert (answer.status_code, answer.json()) == (
        422,
        {"error": {"code": "invalid-input"}},
    )
    assert files.requests == []
    assert LINK_TOKEN not in caplog.text
