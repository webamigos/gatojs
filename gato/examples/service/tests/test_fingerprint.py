from gato_auth import verify
from service_world import SECRET, signed_headers
from standardwebhooks import Webhook

BODY = b'{"title":"Sales"}'


def fingerprint(target: str, method: str = "POST", body: bytes = BODY) -> str:
    path, _, query = target.partition("?")
    headers = signed_headers(method, target, body, key="create-report-1")
    scope = {
        "type": "http",
        "method": method,
        "raw_path": path.encode(),
        "query_string": query.encode(),
        "headers": [(name.encode(), value.encode()) for name, value in headers.items()],
    }
    return verify(scope, body, Webhook(SECRET), "reports").fingerprint


# sha256 of 'POST\n/v1/reports\n{"title":"Sales"}'
def test_the_fingerprint_without_a_query_is_made_of_method_path_and_body():
    assert (
        fingerprint("/v1/reports")
        == "e34a46ede16bba18aa08b5963b54da124487e1b525eabccd161ccef3a0630bc0"
    )


# sha256 of 'POST\n/v1/reports?tag=a&tag=b\n{"title":"Sales"}'
def test_the_fingerprint_has_the_query_after_the_path():
    assert (
        fingerprint("/v1/reports?tag=a&tag=b")
        == "516ff6fb7bce8f1469390896c4a213b1eb0028ddc84f5aa42e413e45110ebe83"
    )


def test_requests_that_differ_only_in_the_query_have_different_fingerprints():
    first = fingerprint("/v1/reports?tag=a&tag=b")
    assert fingerprint("/v1/reports?tag=b&tag=a") != first
    assert fingerprint("/v1/reports?tag=a") != first
    assert fingerprint("/v1/reports") != first


def test_a_repeated_request_has_the_same_fingerprint():
    first = fingerprint("/v1/reports?tag=a&tag=b")
    assert fingerprint("/v1/reports?tag=a&tag=b") == first


def test_another_method_path_or_body_has_another_fingerprint():
    first = fingerprint("/v1/reports?tag=a")
    assert fingerprint("/v1/reports?tag=a", method="PUT") != first
    assert fingerprint("/v1/report?tag=a") != first
    assert fingerprint("/v1/reports?tag=a", body=b'{"title":"Salez"}') != first
