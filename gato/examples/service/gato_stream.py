import asyncio
import inspect
import json
import logging
from collections.abc import AsyncGenerator, Callable
from concurrent.futures import Future, ThreadPoolExecutor
from functools import partial
from typing import Any

from starlette.responses import Response, StreamingResponse
from starlette.types import Receive, Scope, Send

from gato_auth import GatoCall

# GatoJS refuses a longer line.
MAX_LINE_BYTES = 65_536

logger = logging.getLogger("gato_stream")


class WorkFailed(Exception):
    """Ends the work with a code that GatoJS can translate for the user."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class WorkCancelled(Exception):
    """Nobody waits for the work any more. Let it pass, so that the work stops."""


class Progress:
    """Given to the work. Safe to use from any thread."""

    def __init__(self) -> None:
        self._loop = asyncio.get_running_loop()
        self._lines: asyncio.Queue[tuple[bytes, bool]] = asyncio.Queue()
        self._closed = False

    @property
    def cancelled(self) -> bool:
        return self._closed

    def report(self, event: Any) -> None:
        if self._closed:
            raise WorkCancelled
        try:
            line = _line({"event": event})
        except (TypeError, ValueError, RecursionError) as error:
            logger.warning("Skipped an event that is not JSON: %s", error)
            return
        if len(line) > MAX_LINE_BYTES:
            logger.warning("Skipped an event of %d bytes", len(line))
            return
        self._put(line)

    def _put(self, line: bytes, is_last: bool = False) -> None:
        self._loop.call_soon_threadsafe(self._lines.put_nowait, (line, is_last))


Work = Callable[[Progress], Any]


def stream_work(
    call: GatoCall, work: Work, *, keep_alive_seconds: float = 15.0
) -> Response:
    """Run the work and send its events, then its result, one JSON object per line.

    The work is a plain function, which gets a thread of its own, or a coroutine
    function, which must not block. An empty line fills every silence, because
    GatoJS gives up a connection that is silent for 60 seconds.
    """
    return _WorkResponse(_lines(call, work, keep_alive_seconds))


class _WorkResponse(StreamingResponse):
    def __init__(self, lines: AsyncGenerator[bytes, None]) -> None:
        # The second header asks nginx not to hold the lines back.
        super().__init__(
            lines,
            media_type="application/x-ndjson",
            headers={"X-Accel-Buffering": "no"},
        )
        self._work_lines = lines

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            # The client may have left between two lines. Closing stops the work.
            await self._work_lines.aclose()


async def _lines(
    call: GatoCall, work: Work, keep_alive_seconds: float
) -> AsyncGenerator[bytes, None]:
    progress = Progress()
    task = asyncio.create_task(_run(call, work, progress))
    try:
        is_last = False
        while not is_last:
            try:
                line, is_last = await asyncio.wait_for(
                    progress._lines.get(), keep_alive_seconds
                )
            except TimeoutError:
                line = b""
            yield line + b"\n"
    finally:
        progress._closed = True
        task.cancel()


async def _run(call: GatoCall, work: Work, progress: Progress) -> None:
    last_line = _error_line("internal")
    try:
        last_line = _result_line(await _call(call, work, progress))
    except WorkFailed as failure:
        last_line = _error_line(failure.code)
    except WorkCancelled:
        pass
    except (Exception, SystemExit) as error:
        # A SystemExit that leaves this task would stop the whole server.
        _log_crash(call, error)
    finally:
        progress._put(last_line, is_last=True)


async def _call(call: GatoCall, work: Work, progress: Progress) -> Any:
    # Not the shared pool: a few long works would leave no thread for other requests.
    thread = ThreadPoolExecutor(max_workers=1)
    future = thread.submit(work, progress)
    thread.shutdown(wait=False)
    try:
        result = await asyncio.wrap_future(future)
    except asyncio.CancelledError:
        # A thread cannot be stopped from outside, so it may still crash later.
        future.add_done_callback(partial(_log_late_crash, call))
        raise
    # A coroutine function has only made its coroutine so far. It runs here.
    return await result if inspect.isawaitable(result) else result


def _log_late_crash(call: GatoCall, future: Future) -> None:
    error = None if future.cancelled() else future.exception()
    if error is not None and not isinstance(error, (WorkFailed, WorkCancelled)):
        _log_crash(call, error)


def _log_crash(call: GatoCall, error: BaseException) -> None:
    logger.error(
        "Work crashed (organization %s, idempotency key %s)",
        call.organization_id,
        call.idempotency_key,
        exc_info=error,
    )


def _result_line(result: Any) -> bytes:
    line = _line({"result": result})
    if len(line) <= MAX_LINE_BYTES:
        return line
    logger.warning("The result has %d bytes. Use a write link for it.", len(line))
    return _error_line("result-too-large")


def _error_line(code: str) -> bytes:
    return _line({"error": {"code": code}})


def _line(message: dict[str, Any]) -> bytes:
    text = json.dumps(
        message, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    )
    return text.encode()
