import csv
import io
import os
import sqlite3
import tempfile
import time
from contextlib import closing
from functools import partial
from http import HTTPStatus
from typing import Annotated, TextIO

from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from standardwebhooks import Webhook
from starlette.exceptions import HTTPException

from gato_auth import GatoAuth, GatoCall, error_response, gato_call
from gato_files import FileTooLarge, Link, download, upload
from gato_stream import Progress, WorkFailed, stream_work

MAX_SOURCE_BYTES = 50 * 1024 * 1024
DATABASE = os.environ.get("REPORTS_DATABASE", "reports.db")
# A signature is valid for 5 minutes before and after its timestamp.
REMEMBER_SECONDS = 15 * 60

app = FastAPI(title="Reports", openapi_url=None)

Call = Annotated[GatoCall, Depends(gato_call)]


class Preview(BaseModel):
    text: str


class Conversion(BaseModel):
    source: Link
    result: Link


@app.post("/v1/previews")
def preview(source: Preview) -> Preview:
    result = io.StringIO()
    use_commas(io.StringIO(source.text, newline=""), result)
    return Preview(text=result.getvalue())


@app.post("/v1/conversions")
def convert(links: Conversion, call: Call) -> Response:
    return stream_work(call, partial(convert_file, links))


def convert_file(links: Conversion, progress: Progress) -> dict[str, int]:
    try:
        source = download(links.source, MAX_SOURCE_BYTES)
    except FileTooLarge as error:
        raise WorkFailed("input-too-large") from error

    with (
        io.TextIOWrapper(source, encoding="utf-8", newline="") as text,
        tempfile.TemporaryFile("w+", encoding="utf-8", newline="") as result,
    ):
        progress.report({"step": "downloaded"})
        try:
            rows = use_commas(text, result)
        except (UnicodeDecodeError, csv.Error) as error:
            raise WorkFailed("input-not-csv") from error
        progress.report({"step": "converted"})
        result.flush()
        upload(links.result, result.buffer)
    return {"rows": rows}


def use_commas(source: TextIO, result: TextIO) -> int:
    writer = csv.writer(result, lineterminator="\n")
    rows = 0
    for row in csv.reader(source, delimiter=";"):
        writer.writerow(row)
        rows += 1
    return rows


def remember_webhook_id(webhook_id: str) -> bool:
    """In a database, because all processes of the service must share the ids.

    Only processes on one machine share this SQLite file. For replicas on several
    machines, use a database server or Redis.
    """
    now = time.time()
    with closing(sqlite3.connect(DATABASE)) as db, db:
        db.execute("DELETE FROM seen_webhook_ids WHERE expires_at < ?", (now,))
        added = db.execute(
            "INSERT INTO seen_webhook_ids VALUES (?, ?) ON CONFLICT DO NOTHING",
            (webhook_id, now + REMEMBER_SECONDS),
        )
        return added.rowcount == 1


# GatoJS reads errors as {"error": {"code": "…"}}, FastAPI writes {"detail": …}.
@app.exception_handler(RequestValidationError)
def handle_invalid_input(
    request: Request, error: RequestValidationError
) -> JSONResponse:
    return error_response(422, "invalid-input")


@app.exception_handler(csv.Error)
def handle_invalid_csv(request: Request, error: csv.Error) -> JSONResponse:
    return error_response(422, "input-not-csv")


@app.exception_handler(HTTPException)
def handle_http_error(request: Request, error: HTTPException) -> JSONResponse:
    phrase = HTTPStatus(error.status_code).phrase
    return error_response(error.status_code, phrase.lower().replace(" ", "-"))


with closing(sqlite3.connect(DATABASE)) as db:
    db.execute(
        "CREATE TABLE IF NOT EXISTS seen_webhook_ids"
        " (id TEXT PRIMARY KEY, expires_at REAL NOT NULL)"
    )

# Add this middleware last. The last one added runs first.
app.add_middleware(
    GatoAuth,
    service="reports",
    webhook=Webhook(os.environ["REPORTS_SERVICE_SECRET"]),
    remember=remember_webhook_id,
)
