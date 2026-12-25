"""The example with routes that only the TypeScript client test calls."""

import asyncio
import time

from fastapi import Request
from gato_auth import gato_call
from gato_stream import stream_work
from main import app

waits = {
    "sync": {"started": False, "cancelled": False},
    "async": {"started": False, "cancelled": False},
}


@app.post("/v1/tests/crash")
async def crash(request: Request):
    def work(progress):
        progress.report({"step": "started"})
        raise RuntimeError("crash-text-for-the-log-only")

    return stream_work(gato_call(request), work)


@app.post("/v1/tests/silence/{keep_alive_ms}")
async def stay_silent(keep_alive_ms: int, request: Request):
    def work(progress):
        time.sleep(1.5)
        return {"rows": 0}

    return stream_work(
        gato_call(request), work, keep_alive_seconds=keep_alive_ms / 1000
    )


@app.post("/v1/tests/waits/sync")
async def wait_in_a_thread(request: Request):
    def work(progress):
        waits["sync"]["started"] = True
        progress.report({"step": "waiting"})
        given_up_at = time.monotonic() + 10
        while not progress.cancelled and time.monotonic() < given_up_at:
            time.sleep(0.01)
        waits["sync"]["cancelled"] = progress.cancelled

    return stream_work(gato_call(request), work)


@app.post("/v1/tests/waits/async")
async def wait_in_a_coroutine(request: Request):
    async def work(progress):
        waits["async"]["started"] = True
        progress.report({"step": "waiting"})
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            waits["async"]["cancelled"] = True
            raise

    return stream_work(gato_call(request), work)


@app.get("/v1/tests/waits/{kind}")
async def show_wait(kind: str) -> dict[str, bool]:
    return waits[kind]
