import gzip
import io
import logging
import tempfile
import threading
import traceback
from inspect import signature

import pytest
from gato_files import FileTooLarge, Link, TransferFailed, download, upload
from pydantic import BaseModel, ValidationError
from service_world import LINK_SIGNATURE, LINK_TOKEN, FileServer

ADDED_BY_HTTP = {"host", "accept", "accept-encoding", "connection", "user-agent"}
CSV = "imię;kwota\nZażółć;1\n".encode()


def read_link(files: FileServer, **changes) -> Link:
    return Link.model_validate(files.read_link(**changes))


def write_link(files: FileServer, **changes) -> Link:
    return Link.model_validate(files.write_link(**changes))


def assert_no_link(text: str) -> None:
    assert LINK_TOKEN not in text
    assert LINK_SIGNATURE not in text
    assert "never-log-me" not in text
    assert "/api/storage/links" not in text


def everything_said(error: BaseException) -> str:
    return "".join(traceback.format_exception(error)) + repr(error) + str(error)


def test_downloads_a_file_and_leaves_nothing_behind(files, temporary_files):
    files.reply(body=CSV)
    link = read_link(files, headers={"X-Extra": "yes"})
    with download(link, max_bytes=1_000) as source:
        assert source.read() == CSV
    assert temporary_files() == []
    [request] = files.requests
    assert (request["method"], request["target"]) == (
        "GET",
        "/api/storage/links/link-token-never-log-me"
        "?X-Amz-Signature=link-signature-never-log-me",
    )
    assert ("x-extra", "yes") in request["headers"]


@pytest.mark.parametrize("declared", [-1, None], ids=["length", "no-length"])
def test_a_file_of_exactly_max_bytes_is_accepted(files, declared):
    files.reply(body=b"0123456789", declared=declared)
    with download(read_link(files), max_bytes=10) as source:
        assert source.read() == b"0123456789"


@pytest.mark.parametrize("declared", [-1, None], ids=["length", "no-length"])
def test_one_byte_more_is_refused_and_no_file_is_left(files, temporary_files, declared):
    files.reply(body=b"0123456789x", declared=declared)
    # The caught error is still alive below, so a file that waits for the garbage collector is found.
    with pytest.raises(FileTooLarge) as caught:
        download(read_link(files), max_bytes=10)
    assert temporary_files() == []
    assert_no_link(everything_said(caught.value))


def test_a_declared_length_over_the_limit_is_refused_before_the_body(files):
    files.reply(body=b"", declared=5_000_000_000)
    with pytest.raises(FileTooLarge):
        download(read_link(files), max_bytes=10)


def test_a_file_without_a_length_is_not_read_to_the_end(files):
    sent = []
    is_finished = threading.Event()

    def pour(handler) -> None:
        try:
            handler.send_response(200)
            handler.send_header("Connection", "close")
            handler.end_headers()
            for _ in range(400):
                handler.wfile.write(b"x" * 65_536)
                sent.append(65_536)
        finally:
            is_finished.set()

    files.answer = pour
    with pytest.raises(FileTooLarge):
        download(read_link(files), max_bytes=100_000)
    assert is_finished.wait(5)
    assert sum(sent) < 20_000_000


def test_a_file_shorter_than_its_declared_length_is_an_error(files, temporary_files):
    files.reply(body=b"half", declared=8)
    with pytest.raises(TransferFailed) as caught:
        download(read_link(files), max_bytes=1_000)
    assert not isinstance(caught.value, FileTooLarge)
    assert temporary_files() == []
    assert_no_link(everything_said(caught.value))


def test_a_small_compressed_answer_cannot_unpack_over_the_limit(files, temporary_files):
    packed = gzip.compress(b"0" * 5_000_000)
    files.reply(body=packed, headers={"Content-Encoding": "gzip"})
    with pytest.raises(TransferFailed):
        download(read_link(files), max_bytes=100_000)
    assert temporary_files() == []


def test_a_damaged_compressed_answer_is_an_error_of_the_transfer(files):
    files.reply(body=b"not gzip at all", headers={"Content-Encoding": "gzip"})
    with pytest.raises(TransferFailed):
        download(read_link(files), max_bytes=1_000)


def test_a_silent_storage_is_given_up(files, temporary_files):
    is_over = threading.Event()

    def stall(handler) -> None:
        handler.send_response(200)
        handler.send_header("Content-Length", "10")
        handler.end_headers()
        handler.wfile.write(b"01234")
        is_over.wait(3)
        handler.wfile.write(b"56789")

    files.answer = stall
    try:
        with pytest.raises(TransferFailed) as caught:
            download(read_link(files), max_bytes=1_000, timeout_seconds=0.2)
    finally:
        is_over.set()
    assert temporary_files() == []
    assert_no_link(everything_said(caught.value))


def test_an_upload_to_a_silent_storage_is_given_up(files):
    is_over = threading.Event()
    files.answer = lambda handler: is_over.wait(3)
    try:
        with pytest.raises(TransferFailed):
            upload(write_link(files), b"a", timeout_seconds=0.2)
    finally:
        is_over.set()


@pytest.mark.parametrize("status", [204, 206, 400, 403, 404, 500, 503])
def test_a_refused_download_names_the_status_and_not_the_link(
    files, temporary_files, status
):
    body = b"" if status == 204 else b"<Error>canonical-request-detail</Error>"
    files.reply(status, body, declared=None if status == 204 else -1)
    with pytest.raises(TransferFailed) as caught:
        download(read_link(files), max_bytes=1_000)
    assert str(status) in str(caught.value)
    text = everything_said(caught.value)
    assert_no_link(text)
    assert "canonical-request-detail" not in text
    assert temporary_files() == []


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_a_redirect_is_not_followed(files, status):
    other = FileServer()
    other.reply(body=b"from another host")
    try:
        files.reply(status, headers={"Location": other.url + "/elsewhere"})
        with pytest.raises(TransferFailed, match=str(status)):
            download(read_link(files), max_bytes=1_000)
        with pytest.raises(TransferFailed, match=str(status)):
            upload(write_link(files), b"a,b")
        assert other.requests == []
        assert len(files.requests) == 2
    finally:
        other.close()


@pytest.mark.parametrize(
    "start",
    [
        "http://127.0.0.1:1",
        "http://127.0.0.1:99999",
        "http://127.0.0.1:port",
        "ftp://127.0.0.1",
        "http://",
        "",
    ],
    ids=[
        "closed-port",
        "no-such-port",
        "port-is-text",
        "other-scheme",
        "no-host",
        "no-origin",
    ],
)
def test_an_address_that_cannot_be_reached_is_a_failed_transfer(files, start):
    url = files.read_link()["url"].replace(files.url, start)
    for attempt in (
        lambda: download(read_link(files, url=url), max_bytes=1_000),
        lambda: upload(write_link(files, url=url), b"a,b"),
    ):
        with pytest.raises(TransferFailed) as caught:
            attempt()
        assert_no_link(everything_said(caught.value))
    assert files.requests == []


def test_a_header_that_cannot_be_sent_is_not_repeated_in_the_error(files):
    headers = {"X-Signature": f"{LINK_SIGNATURE}\n"}
    for attempt in (
        lambda: download(read_link(files, headers=headers), max_bytes=1_000),
        lambda: upload(write_link(files, headers=headers), b"a,b"),
    ):
        with pytest.raises(TransferFailed) as caught:
            attempt()
        assert_no_link(everything_said(caught.value))


def test_a_link_works_only_in_its_own_direction(files):
    with pytest.raises(TransferFailed):
        download(write_link(files), max_bytes=1_000)
    with pytest.raises(TransferFailed):
        upload(read_link(files), b"a,b")
    assert files.requests == []


def sent_headers(files: FileServer) -> list[tuple[str, str]]:
    [request] = files.requests
    return sorted(h for h in request["headers"] if h[0] not in ADDED_BY_HTTP)


def test_an_upload_sends_the_headers_of_the_link_and_the_length_and_nothing_else(files):
    assert upload(write_link(files), CSV) is None
    assert sent_headers(files) == [
        ("content-length", "25"),
        ("content-type", "text/csv"),
        ("if-none-match", "*"),
    ]
    assert files.requests[0]["method"] == "PUT"
    assert files.requests[0]["body"] == CSV


def test_an_upload_adds_no_content_type_of_its_own(files):
    upload(write_link(files, headers={}), b"a,b")
    assert sent_headers(files) == [("content-length", "3")]


def test_an_empty_upload_still_has_a_length(files):
    upload(write_link(files, headers={}), b"")
    assert sent_headers(files) == [("content-length", "0")]


def test_uploads_a_whole_file_that_was_just_written(files):
    with tempfile.TemporaryFile() as result:
        result.write(b"a,b\n")
        result.write(b"c,d\n")
        upload(write_link(files), result)
    assert files.requests[0]["body"] == b"a,b\nc,d\n"
    assert ("content-length", "8") in files.requests[0]["headers"]


def test_uploads_a_file_in_memory_from_its_start(files):
    result = io.BytesIO()
    result.write(b"a,b\n")
    upload(write_link(files), result)
    assert files.requests[0]["body"] == b"a,b\n"
    assert ("content-length", "4") in files.requests[0]["headers"]


@pytest.mark.parametrize("status", [400, 403, 409, 412, 413, 500])
def test_a_refused_upload_names_the_status_and_not_the_link(files, status):
    files.reply(status, b"<Error>canonical-request-detail</Error>")
    with pytest.raises(TransferFailed) as caught:
        upload(write_link(files), b"a,b")
    assert str(status) in str(caught.value)
    text = everything_said(caught.value)
    assert_no_link(text)
    assert "canonical-request-detail" not in text


def test_no_library_writes_a_link_to_the_log(files, caplog):
    caplog.set_level(logging.DEBUG)
    files.reply(body=CSV)
    download(read_link(files), max_bytes=1_000).close()
    upload(write_link(files), CSV)
    location = {"Location": files.read_link()["url"]}
    files.reply(302, headers=location)
    with pytest.raises(TransferFailed):
        download(read_link(files), max_bytes=1_000)
    assert len(files.requests) == 3
    assert_no_link(caplog.text)


class Conversion(BaseModel):
    source: Link
    result: Link


def test_a_link_hides_its_address_when_it_is_printed(files):
    link = read_link(files)
    conversion = Conversion.model_validate(
        {"source": files.read_link(), "result": files.write_link()}
    )
    assert_no_link(f"{link} {link!r} {conversion} {conversion!r}")


@pytest.mark.parametrize(
    "change", [{"headers": None}, {"method": "POST"}, {"headers": {"X-Count": 1}}]
)
def test_a_malformed_link_is_reported_without_its_address(files, change):
    with pytest.raises(ValidationError) as caught:
        Link.model_validate(files.read_link(**change))
    assert_no_link(str(caught.value))


def test_an_incomplete_link_is_reported_without_its_address(files):
    with pytest.raises(ValidationError) as caught:
        Link.model_validate({"method": "GET", "url": files.read_link()["url"]})
    assert_no_link(str(caught.value))


def test_a_transfer_waits_60_seconds_by_default():
    assert signature(download).parameters["timeout_seconds"].default == 60
    assert signature(upload).parameters["timeout_seconds"].default == 60
