import logging
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, BinaryIO, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field

# These libraries log addresses and headers, and whoever reads a link can use it.
for name in ("httpx", "httpcore"):
    logging.getLogger(name).setLevel(logging.WARNING)


class Link(BaseModel):
    """A signed link to one file. Keep it out of logs and error messages."""

    model_config = ConfigDict(hide_input_in_errors=True)

    method: Literal["GET", "PUT"]
    url: str = Field(repr=False)
    headers: dict[str, str] = Field(repr=False)


class TransferFailed(Exception):
    """The file was not transferred. Its text never contains the link."""


class FileTooLarge(TransferFailed):
    """The file has more bytes than the service accepts."""


def download(link: Link, max_bytes: int, *, timeout_seconds: float = 60.0) -> BinaryIO:
    """Copy the file to a temporary one, which disappears when you close it.

    This blocks. In a coroutine use `await asyncio.to_thread(download, …)`.
    The timeout is the longest silence of the storage, not the whole time.
    """
    file = tempfile.TemporaryFile()
    try:
        # A small compressed answer could unpack to gigabytes, so none is accepted.
        headers = {"Accept-Encoding": "identity", **link.headers}
        with _answer(link, "GET", headers, timeout_seconds) as answer:
            if answer.headers.get("content-encoding", "identity") != "identity":
                raise TransferFailed("The storage sent a compressed answer")
            _check_size(int(answer.headers.get("content-length", 0)), max_bytes)
            for chunk in answer.iter_raw():
                _check_size(file.tell() + len(chunk), max_bytes)
                file.write(chunk)
        file.seek(0)
        return file
    except BaseException:
        file.close()
        raise


def upload(
    link: Link, body: bytes | BinaryIO, *, timeout_seconds: float = 60.0
) -> None:
    """Send the bytes, or the whole file from its start. This blocks too."""
    if not isinstance(body, bytes):
        body.seek(0)
    with _answer(link, "PUT", link.headers, timeout_seconds, content=body):
        pass


def _check_size(size: int, max_bytes: int) -> None:
    if size > max_bytes:
        raise FileTooLarge(f"The file has more than {max_bytes} bytes")


@contextmanager
def _answer(
    link: Link, method: str, headers: dict[str, str], timeout: float, **options: Any
) -> Iterator[httpx.Response]:
    if link.method != method:
        raise TransferFailed(f"A link for {link.method} was used for {method}")
    try:
        with httpx.stream(
            method, link.url, headers=headers, timeout=timeout, **options
        ) as answer:
            if answer.status_code != 200:
                raise TransferFailed(f"The storage answered {answer.status_code}")
            yield answer
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, OverflowError) as error:
        # Only the type, and `from None`: the text of the error can contain the link.
        raise TransferFailed(f"No answer: {type(error).__name__}") from None
