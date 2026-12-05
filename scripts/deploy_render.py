"""Deploy a CI-tested revision to the configured Render services."""

import json
import os
import re
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

RENDER_API = "https://api.render.com/v1"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def origin(name):
    value = os.environ[name].rstrip("/")
    parsed = urlsplit(value)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.path
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError(f"{name} must be an HTTPS origin")
    return value


def request(url, token=None, payload=None, statuses=(200,), origin_header=None):
    headers = {"Accept": "*/*"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if payload is not None:
        headers["Content-Type"] = "application/json"
    if origin_header:
        headers["Origin"] = origin_header
    req = Request(url, data=payload, headers=headers)
    try:
        with build_opener(NoRedirect).open(req, timeout=45) as response:
            status = response.status
            body = response.read(2_000_000)
            if (
                origin_header
                and response.headers.get("Access-Control-Allow-Origin") != origin_header
            ):
                raise RuntimeError("Backend did not allow the configured web origin")
    except HTTPError as error:
        status = error.code
        body = b""
    if status not in statuses:
        raise RuntimeError(f"Unexpected HTTP status {status}")
    return body


def deploy(service_id, sha, token, label):
    service_url = f"{RENDER_API}/services/{service_id}/deploys"
    payload = json.dumps({"commitId": sha}).encode()
    result = json.loads(request(service_url, token, payload, statuses=(201, 202)))
    deploy_id = result.get("id")
    if not isinstance(deploy_id, str) or not re.fullmatch(
        r"dep-[A-Za-z0-9]+", deploy_id
    ):
        raise RuntimeError("Render returned an invalid deploy ID")
    print(f"{label} deploy: {deploy_id}", flush=True)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        summary.write(f"- {label}: `{deploy_id}` for `{sha}`\n")
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        state = json.loads(request(f"{service_url}/{deploy_id}", token))
        status = state.get("status")
        if status == "live":
            if state.get("commit", {}).get("id") != sha:
                raise RuntimeError(f"{label} deployed an unexpected commit")
            return
        if status not in {
            "created",
            "queued",
            "build_in_progress",
            "update_in_progress",
            "pre_deploy_in_progress",
        }:
            raise RuntimeError(f"{label} did not reach a live deployment")
        time.sleep(8)
    raise TimeoutError(f"{label} deploy timed out")


def main():
    sha = os.environ["GITHUB_SHA"]
    backend_id = os.environ["RENDER_BACKEND_SERVICE_ID"]
    frontend_id = os.environ["RENDER_FRONTEND_SERVICE_ID"]
    token = os.environ["RENDER_API_TOKEN"]
    api = origin("PROD_API_ORIGIN")
    web = origin("PROD_WEB_ORIGIN")
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or not token:
        raise ValueError("A Git SHA and Render API token are required")
    if backend_id == frontend_id or not all(
        re.fullmatch(r"srv-[A-Za-z0-9]+", value) for value in (backend_id, frontend_id)
    ):
        raise ValueError("Two distinct Render service IDs are required")

    deploy(backend_id, sha, token, "Backend")
    if json.loads(request(f"{api}/health")).get("status") != "ok":
        raise RuntimeError("Backend health check failed")
    catalog = json.loads(request(f"{api}/products", origin_header=web))
    if not isinstance(catalog, dict) or not isinstance(catalog.get("results"), list):
        raise TypeError("Backend catalog smoke did not return a product list")
    request(f"{api}/admin/orders", statuses=(401, 403))
    deploy(frontend_id, sha, token, "Frontend")
    for path in ("/", "/account/addresses"):
        if b'<div id="root">' not in request(f"{web}{path}"):
            raise RuntimeError("Frontend route smoke failed")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        summary.write("- Backend and frontend smoke checks passed.\n")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, TypeError, RuntimeError, OSError, URLError) as error:
        message = (
            str(error) if isinstance(error, RuntimeError) else type(error).__name__
        )
        raise SystemExit(f"Release failed: {message}") from None
