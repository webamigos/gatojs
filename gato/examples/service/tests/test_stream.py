import asyncio
import functools
import inspect
import json
import logging
import sys
import threading
import time

import httpx
import pytest
from gato_auth import GatoCall
from gato_files import Link, download
from gato_stream import WorkCancelled, WorkFailed, stream_work
from service_world import ACME, LINK_SIGNATURE, LINK_TOKEN, USER, eventually, running
from starlette.applications import Starlette
from starlette.routing import Route

CALL = GatoCall(
    organization_id=ACME,
    user_id=USER,
    service_mode=False,
    impersonated_by=None,
    idempotency_key="process-1",
    fingerprint="0" * 64,
)
INTERNAL = b'{"error":{"code":"internal"}}\n'


class Service:
    """Runs the work of a test behind a real server."""

    def __init__(self) -> None:
        self.url = ""
        self.works = {}
        self.options = {}

    def app(self) -> Starlette:
        async def start(request):
            work = self.works[request.path_params["name"]]
            return stream_work(CALL, work, **self.options)

        def start_in_a_thread(request):
            return stream_work(CALL, self.works["work"], **self.options)

        return Starlette(
            routes=[
                Route("/work/{name}", start, methods=["POST"]),
                Route("/work-from-a-thread", start_in_a_thread, methods=["POST"]),
            ]
        )

    def run(self, work, **options) -> httpx.Response:
        with self.open(work, **options) as answer:
            answer.read()
        return answer

    def open(self, work, **options):
        self.works = {"work": work}
        self.options = options
        return httpx.stream("POST", f"{self.url}/work/work", timeout=5)


@pytest.fixture(scope="module")
def running_service():
    service = Service()
    with running(service.app()) as url:
        service.url = url
        yield service


@pytest.fixture
def service(running_service):
    return running_service


@pytest.fixture
def own_service():
    """A server for one test: work that stops it would break the other tests."""
    service = Service()
    with running(service.app()) as url:
        service.url = url
        yield service


def in_both_ways(work):
    """The same work written as a plain function and as a coroutine."""

    async def as_coroutine(progress):
        return work(progress)

    return pytest.mark.parametrize("work", [work, as_coroutine], ids=["sync", "async"])


def messages(body: bytes) -> list:
    return [json.loads(line) for line in body.split(b"\n") if line]


def errors_logged(caplog) -> list[logging.LogRecord]:
    return [record for record in caplog.records if record.levelno >= logging.ERROR]


def two_steps(progress):
    progress.report({"step": 1})
    progress.report({"step": 2})
    return {"ok": True}


@in_both_ways(two_steps)
def test_sends_the_events_in_order_and_then_the_result(service, work):
    answer = service.run(work)
    assert answer.status_code == 200
    assert answer.content == (
        b'{"event":{"step":1}}\n{"event":{"step":2}}\n{"result":{"ok":true}}\n'
    )


def test_a_route_that_is_a_plain_function_can_start_the_work(service):
    service.works, service.options = {"work": two_steps}, {}
    answer = httpx.post(f"{service.url}/work-from-a-thread")
    assert messages(answer.content)[-1] == {"result": {"ok": True}}


async def with_arguments(prefix, progress):
    await asyncio.sleep(0)
    progress.report({"step": 1})
    return {"name": prefix}


@pytest.mark.parametrize(
    "work",
    [
        lambda progress: with_arguments("report", progress),
        functools.partial(with_arguments, "report"),
    ],
    ids=["lambda", "partial"],
)
def test_awaits_a_coroutine_that_a_wrapped_function_returns(service, work):
    assert service.run(work).content == (
        b'{"event":{"step":1}}\n{"result":{"name":"report"}}\n'
    )


def test_work_that_returns_nothing_has_the_result_null(service):
    assert service.run(lambda progress: None).content == b'{"result":null}\n'


def test_every_event_reported_just_before_the_end_arrives(service):
    def work(progress):
        for step in range(2_000):
            progress.report(step)
        return "done"

    received = messages(service.run(work).content)
    assert [message["event"] for message in received[:-1]] == list(range(2_000))
    assert received[-1] == {"result": "done"}


def test_an_event_is_sent_as_it_was_when_it_was_reported(service):
    def work(progress):
        state = {"step": 1}
        progress.report(state)
        state["step"] = 2
        progress.report(state)

    received = messages(service.run(work).content)
    assert received == [
        {"event": {"step": 1}},
        {"event": {"step": 2}},
        {"result": None},
    ]


def test_a_line_break_in_a_text_does_not_break_the_line(service):
    def work(progress):
        progress.report("one\ntwo\r\n\u2028")
        return "Zażółć\n"

    body = service.run(work).content
    assert body.count(b"\n") == 2
    assert messages(body) == [{"event": "one\ntwo\r\n\u2028"}, {"result": "Zażółć\n"}]


def test_two_works_at_the_same_time_do_not_mix(service):
    both_run = threading.Barrier(2, timeout=3)

    def work_named(name):
        def work(progress):
            both_run.wait()
            progress.report(name)
            both_run.wait()
            return name

        return work

    service.works = {"a": work_named("a"), "b": work_named("b")}
    service.options = {}
    bodies = {}

    def post(name):
        bodies[name] = httpx.post(f"{service.url}/work/{name}").content

    threads = [threading.Thread(target=post, args=(name,)) for name in "ab"]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(5)
    assert bodies == {
        "a": b'{"event":"a"}\n{"result":"a"}\n',
        "b": b'{"event":"b"}\n{"result":"b"}\n',
    }


def silent_sync(progress):
    time.sleep(0.4)
    return {"ok": True}


async def silent_async(progress):
    await asyncio.sleep(0.4)
    return {"ok": True}


@pytest.mark.parametrize("work", [silent_sync, silent_async])
def test_silent_work_is_kept_alive_with_empty_lines(service, work):
    body = service.run(work, keep_alive_seconds=0.05).content
    empty_lines = body.removesuffix(b'{"result":{"ok":true}}\n')
    assert empty_lines.strip(b"\n") == b""
    assert 3 <= len(empty_lines) <= 9


def test_the_silence_after_an_event_is_filled_too(service):
    def work(progress):
        progress.report(1)
        time.sleep(0.3)

    body = service.run(work, keep_alive_seconds=0.05).content
    assert body.startswith(b'{"event":1}\n\n\n')
    assert body.endswith(b'\n{"result":null}\n')


def test_an_empty_line_is_sent_every_15_seconds_by_default():
    parameter = inspect.signature(stream_work).parameters["keep_alive_seconds"]
    assert parameter.default == 15


@pytest.mark.parametrize("kind", ["sync", "async"])
@pytest.mark.parametrize(
    ("reports", "keep_alive_seconds", "first"),
    [(True, 30, b'{"event":1}\n'), (False, 0.05, b"\n")],
    ids=["event", "empty-line"],
)
def test_a_line_arrives_while_the_work_still_runs(
    service, kind, reports, keep_alive_seconds, first
):
    has_arrived = threading.Event()

    def sync_work(progress):
        if reports:
            progress.report(1)
        return has_arrived.wait(3)

    async def async_work(progress):
        if reports:
            progress.report(1)
        for _ in range(300):
            if has_arrived.is_set():
                return True
            await asyncio.sleep(0.01)
        return False

    work = sync_work if kind == "sync" else async_work
    with service.open(work, keep_alive_seconds=keep_alive_seconds) as answer:
        lines = answer.iter_raw()
        assert next(lines).startswith(first)
        has_arrived.set()
        rest = b"".join(lines)
    assert rest.endswith(b'{"result":true}\n')


def crash(progress):
    progress.report({"step": 1})
    raise RuntimeError("password of the database is hunter2")


@in_both_ways(crash)
def test_a_crash_ends_with_internal_and_its_text_is_only_in_the_log(
    service, work, caplog
):
    answer = service.run(work)
    assert answer.status_code == 200
    assert answer.content == b'{"event":{"step":1}}\n' + INTERNAL
    assert "password of the database is hunter2" in caplog.text
    assert [record.name for record in errors_logged(caplog)] == ["gato_stream"]


def leave_the_process(progress):
    sys.exit(2)


@in_both_ways(leave_the_process)
def test_sys_exit_ends_with_internal_and_is_logged_as_a_crash(
    own_service, work, caplog
):
    answer = own_service.run(work)
    assert answer.status_code == 200
    assert answer.content == b'{"error":{"code":"internal"}}\n'
    logged = errors_logged(caplog)
    assert [record.name for record in logged] == ["gato_stream"]
    assert "0190a000-0000-7000-8000-000000000001" in logged[0].getMessage()


@in_both_ways(leave_the_process)
def test_sys_exit_does_not_stop_the_other_works_or_the_next_request(own_service, work):
    may_end = threading.Event()

    async def other(progress):
        progress.report("started")
        while not may_end.is_set():
            await asyncio.sleep(0.01)
        return "other"

    with own_service.open(other) as answer:
        lines = answer.iter_raw()
        first = next(lines)
        own_service.works["exit"] = work
        own_service.works["next"] = lambda progress: "next"
        try:
            httpx.post(f"{own_service.url}/work/exit", timeout=5)
        except httpx.TransportError:
            pass
        may_end.set()
        rest = b"".join(lines)
    assert first + rest == b'{"event":"started"}\n{"result":"other"}\n'
    following = httpx.post(f"{own_service.url}/work/next", timeout=5)
    assert following.content == b'{"result":"next"}\n'


def test_the_code_of_a_foreign_exception_is_not_sent(service):
    class DriverError(Exception):
        code = "db-7001"

    def work(progress):
        raise DriverError("db-7001")

    assert service.run(work).content == INTERNAL


def too_large(progress):
    progress.report({"step": 1})
    raise WorkFailed("input-too-large")


@in_both_ways(too_large)
def test_an_error_that_the_work_names_is_the_last_line(service, work):
    answer = service.run(work)
    assert answer.status_code == 200
    assert answer.content == (
        b'{"event":{"step":1}}\n{"error":{"code":"input-too-large"}}\n'
    )


def test_a_failed_download_ends_with_internal_and_the_log_has_no_link(
    service, files, caplog
):
    files.reply(403, b"<Error>expired</Error>")
    link = Link.model_validate(files.read_link())

    def work(progress):
        with download(link, max_bytes=1_000) as source:
            return len(source.read())

    assert service.run(work).content == INTERNAL
    assert "403" in caplog.text
    assert LINK_TOKEN not in caplog.text
    assert LINK_SIGNATURE not in caplog.text


@pytest.mark.parametrize("result", [{1, 2}, float("nan"), b"bytes"], ids=repr)
def test_a_result_that_json_does_not_know_is_a_crash(service, result, caplog):
    assert service.run(lambda progress: result).content == INTERNAL
    assert len(errors_logged(caplog)) == 1


@pytest.mark.parametrize(
    "event", [{1, 2}, float("nan"), float("inf"), "\ud800"], ids=ascii
)
def test_an_event_that_json_does_not_know_does_not_stop_the_work(service, event):
    def work(progress):
        progress.report(event)
        return {"ok": True}

    body = service.run(work).content
    assert body.endswith(b'{"result":{"ok":true}}\n')
    assert b"NaN" not in body
    assert b"Infinity" not in body


def test_an_event_line_of_65536_bytes_is_sent_and_a_longer_one_is_skipped(
    service, caplog
):
    def work(progress):
        progress.report("a" * 65_524)
        progress.report("b" * 65_525)
        progress.report("last")
        return {"ok": True}

    lines = service.run(work).content.split(b"\n")
    assert [len(line) for line in lines] == [65_536, 16, 22, 0]
    assert lines[1:] == [b'{"event":"last"}', b'{"result":{"ok":true}}', b""]
    warnings = [r for r in caplog.records if r.name == "gato_stream"]
    assert [record.levelname for record in warnings] == ["WARNING"]
    assert "bbbbbbbb" not in caplog.text


def test_the_limit_of_a_line_counts_bytes_and_not_letters(service):
    def work(progress):
        progress.report("ł" * 40_000)
        return {"ok": True}

    assert service.run(work).content == b'{"result":{"ok":true}}\n'


def test_a_result_that_does_not_fit_in_a_line_is_an_error_with_a_name(service):
    fits = service.run(lambda progress: "a" * 65_523).content
    assert len(fits) == 65_537
    assert fits.startswith(b'{"result":"aaa')

    longer = service.run(lambda progress: "a" * 65_524).content
    assert longer == b'{"error":{"code":"result-too-large"}}\n'


def test_nothing_follows_the_last_line_when_a_thread_goes_on_reporting(service):
    is_over = threading.Event()
    has_begun = threading.Event()

    def report_for_ever(progress):
        while not is_over.is_set():
            try:
                progress.report("late")
            except WorkCancelled:
                return
            has_begun.set()
            time.sleep(0.0005)

    def work(progress):
        threading.Thread(target=report_for_ever, args=(progress,), daemon=True).start()
        has_begun.wait(3)
        return "done"

    try:
        received = messages(service.run(work).content)
    finally:
        is_over.set()
    assert received[0] == {"event": "late"}
    assert received[-1] == {"result": "done"}
    assert sum("result" in message for message in received) == 1


def leave_after_the_first_line(service, work) -> None:
    with service.open(work, keep_alive_seconds=0.05) as answer:
        next(answer.iter_raw())


def test_plain_work_sees_that_the_client_left(service, caplog):
    seen = []

    def work(progress):
        seen.append(progress.cancelled)
        progress.report(1)
        if eventually(lambda: progress.cancelled, seconds=5):
            seen.append(True)

    leave_after_the_first_line(service, work)
    assert eventually(lambda: seen == [False, True])
    assert errors_logged(caplog) == []


def test_sys_exit_after_the_client_left_is_logged_and_the_service_goes_on(
    own_service, caplog
):
    def work(progress):
        progress.report(1)
        eventually(lambda: progress.cancelled, seconds=5)
        time.sleep(0.2)
        sys.exit(2)

    leave_after_the_first_line(own_service, work)
    assert eventually(lambda: len(errors_logged(caplog)) == 1)
    logged = errors_logged(caplog)
    assert [record.name for record in logged] == ["gato_stream"]
    assert "0190a000-0000-7000-8000-000000000001" in logged[0].getMessage()
    assert own_service.run(lambda progress: "next").content == b'{"result":"next"}\n'


def test_plain_work_that_only_reports_is_stopped_by_its_next_report(service):
    stopped = threading.Event()
    given_up_at = time.monotonic() + 5

    def work(progress):
        try:
            while time.monotonic() < given_up_at:
                progress.report(1)
                time.sleep(0.01)
        except WorkCancelled:
            stopped.set()
            raise

    leave_after_the_first_line(service, work)
    assert stopped.wait(2)


def test_a_coroutine_is_cancelled_when_the_client_leaves(service, caplog):
    cancelled = threading.Event()

    async def work(progress):
        progress.report(1)
        try:
            await asyncio.sleep(5)
        except asyncio.CancelledError:
            if progress.cancelled:
                cancelled.set()
            raise

    leave_after_the_first_line(service, work)
    assert cancelled.wait(2)
    assert errors_logged(caplog) == []


def test_work_is_not_cancelled_while_the_client_waits(service):
    def work(progress):
        time.sleep(0.2)
        return progress.cancelled

    body = service.run(work, keep_alive_seconds=0.05).content
    assert body.endswith(b'\n{"result":false}\n')
