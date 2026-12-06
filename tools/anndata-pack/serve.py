"""Serve packed outputs to a local vizarr, optionally proxying reads from private Azure storage.

- /data/<path>  files under --dir, with permissive CORS
- /blob/<path>  read-only proxy to https://<account>.blob.core.windows.net/<container>/<path>,
                enabled with --azure ACCOUNT/CONTAINER

A storage account whose CORS rules do not allow localhost cannot be read by a local viewer
directly. The proxy reads it server side with a short-lived, read-only user-delegation SAS made
from your `az login` at startup. The SAS stays in this process and never reaches the browser.

    python serve.py --dir out --port 8765 [--azure myaccount/mycontainer --hours 4]
"""

import argparse
import datetime as dt
import subprocess
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PASSED_HEADERS = ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified")


def make_sas(account: str, container: str, hours: int) -> str:
    """Create a read-only user-delegation SAS for the container with the Azure CLI login."""
    expiry = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%MZ")
    return subprocess.run(
        ["az", "storage", "container", "generate-sas", "--account-name", account, "--name", container,
         "--permissions", "r", "--expiry", expiry, "--auth-mode", "login", "--as-user", "-o", "tsv"],
        check=True, capture_output=True, text=True,
    ).stdout.strip()


class Handler(SimpleHTTPRequestHandler):
    """Static files under /data, and a read-only blob proxy under /blob."""

    blob_base = ""
    sas = ""

    def end_headers(self) -> None:
        """Answer every response with permissive CORS, as a public bucket would."""
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Range")
        self.send_header("Access-Control-Expose-Headers", "Content-Range, Content-Length")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        """Answer CORS preflight requests."""
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        """Route to the blob proxy or the static files."""
        self._route(head=False)

    def do_HEAD(self) -> None:
        """Route to the blob proxy or the static files."""
        self._route(head=True)

    def _route(self, head: bool) -> None:
        """Serve /blob/ through the proxy and /data/ from disk; refuse anything else."""
        path = self.path.split("?", 1)[0]
        if path.startswith("/blob/") and self.blob_base:
            self._proxy(path[len("/blob/"):], head)
        elif path.startswith("/data/"):
            self.path = path[len("/data"):]
            if head:
                super().do_HEAD()
            else:
                super().do_GET()
        else:
            self.send_error(404)

    def _proxy(self, blob_path: str, head: bool) -> None:
        """Fetch one blob (or a byte range of it) and relay status, headers and body."""
        request = urllib.request.Request(f"{self.blob_base}/{blob_path}?{self.sas}", method="HEAD" if head else "GET")
        if "Range" in self.headers:
            request.add_header("Range", self.headers["Range"])
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                body = b"" if head else response.read()
                self.send_response(response.status)
                for name in PASSED_HEADERS:
                    if response.headers.get(name):
                        self.send_header(name, response.headers[name])
                self.end_headers()
                self.wfile.write(body)
        except urllib.error.HTTPError as error:
            self.send_response(error.code)
            self.send_header("Content-Length", "0")
            self.end_headers()

    def log_message(self, fmt: str, *args) -> None:
        """Log only failures other than 404, which is how zarr readers find absent chunks."""
        if len(args) > 1 and str(args[1])[:1] in ("4", "5") and str(args[1]) != "404":
            super().log_message(fmt, *args)


def main() -> None:
    """Optionally create the SAS, then serve."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dir", type=Path, default=Path("out"))
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--azure", metavar="ACCOUNT/CONTAINER", help="proxy reads from this Azure container")
    parser.add_argument("--hours", type=int, default=4, help="lifetime of the proxy's read-only SAS")
    args = parser.parse_args()

    if args.azure:
        account, container = args.azure.split("/", 1)
        Handler.blob_base = f"https://{account}.blob.core.windows.net/{container}"
        Handler.sas = make_sas(account, container, args.hours)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=str(args.dir.resolve())))
    print(f"Serving {args.dir.resolve()} at http://localhost:{args.port}/data/")
    if args.azure:
        print(f"Proxying {Handler.blob_base} at http://localhost:{args.port}/blob/ (read-only, {args.hours}h)")
    server.serve_forever()


if __name__ == "__main__":
    main()
