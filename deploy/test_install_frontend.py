"""Run the standalone installer over loopback, keeping both directories and secrets private."""

import hashlib
import json
import secrets
import tempfile
import threading
import time
import unittest
from contextlib import contextmanager
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import configure
import web_install
from connection_bundle import encode_bundle
from install_plan import Issue, Plan


@contextmanager
def serving(handler):
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        server.origin = f"http://127.0.0.1:{server.server_port}"
        thread = threading.Thread(
            target=server.serve_forever, args=(0.05,), daemon=True
        )
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


class Backend(BaseHTTPRequestHandler):
    """Only the backend is simulated. It requires approval and permits one redemption."""

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != "/health/ready":
            return self.send_error(404)
        self.server.checks += 1
        self.send_response(200 if self.server.ready else 503)
        self.end_headers()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        server = self.server
        if self.path == "/_nodes/invitations/submit" and body == server.application:
            data = server.ticket
        elif self.path == "/_nodes/invitations/poll" and body == {
            key: server.ticket[key] for key in ("proof", "invitation_id")
        }:
            if server.redeemed:
                return self.send_error(410)
            data = {"state": "pending"}
            if server.approved:
                data = {"state": "redeemed", "connection": server.connection}
                server.redeemed = True
        else:
            return self.send_error(400)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"success": True, "data": data}).encode())


class FrontendInstallTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict("os.environ", {}, clear=True))
        self.enterContext(patch.object(configure, "DOCKER", root / "docker"))
        configure.DOCKER.mkdir()
        self.path = root / "config.yaml"
        self.site = "https://blog.example.com"
        self.node = "web-remote"
        self.receiver = "http://127.0.0.1:3000"
        self.code = secrets.token_urlsafe(18)
        self.token = ""
        self.api = api = self.enterContext(serving(Backend))
        api.application = {
            "code": self.code,
            "site_url": self.site,
            "receiver_url": self.receiver,
        }
        api.ready = api.approved = api.redeemed = False
        api.checks = 0
        api.ticket = {
            "node_id": self.node,
            "invitation_id": hashlib.sha256(self.code.encode()).hexdigest(),
            "proof": secrets.token_urlsafe(32),
            "fingerprint": "ABCD-0123-EFAB",
            "expires_at": int(time.time()) + 300,
        }
        suffix = hashlib.sha256(self.node.encode()).hexdigest()[:16].upper()
        self.epoch = str(uuid4())
        self.tokens = {
            key: {
                "name": f"{direction}_NODE_{suffix}_TOKEN",
                "value": secrets.token_urlsafe(32),
            }
            for key, direction in (
                ("inbound", "NEXTJS_TO_FASTAPI"),
                ("outbound", "FASTAPI_TO_NEXTJS"),
            )
        }
        api.connection = encode_bundle(
            {
                "format": "everunfold-node-connection/v1",
                "node_id": self.node,
                "source_epoch": self.epoch,
                "backend_public_url": api.origin,
                "tokens": self.tokens,
            }
        )
        self.wizard = self.enterContext(serving(web_install.Handler))
        plan = Plan(
            configure.configure(native=True), "frontend", "native", existing=False
        )
        self.wizard.session = web_install.Session(plan, self.wizard.origin)
        self.unlock = self.wizard.session.code

    def post(self, action, status=200, **values):
        http = HTTPConnection(*self.wizard.server_address, timeout=8)
        try:
            http.request(
                "POST",
                "/setup/" + action,
                json.dumps(values),
                {
                    "Content-Type": "application/json",
                    "Origin": self.wizard.origin,
                    "X-Install-Session": self.token,
                },
            )
            response = http.getresponse()
            result = response.read().decode()
            self.assertEqual(response.status, status, action)
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            for secret in (
                self.unlock,
                self.code,
                self.api.ticket["proof"],
                self.api.connection,
                *(item["value"] for item in self.tokens.values()),
            ):
                self.assertFalse(secret in result, f"{action} exposed a credential")
            return json.loads(result)
        finally:
            http.close()

    def test_invite_approve_review_save_and_reopen(self):
        self.post("status", 400)
        self.post("unlock", 400, code="wrong")
        login = self.post("unlock", code=self.unlock)
        self.assertEqual(login["kind"], "join")
        self.token = login["token"]
        form = {"site": self.site, "peers": "127.0.0.1", "internal": ""}
        self.post("check", 400, **form)
        ticket = self.post(
            "invite",
            api=self.api.origin,
            site=self.site,
            receiver=self.receiver,
            code=self.code,
        )
        self.assertEqual(ticket["fingerprint"], self.api.ticket["fingerprint"])
        self.assertEqual(self.post("status")["ticket"]["node"], self.node)
        self.assertTrue(self.post("poll")["waiting"])
        self.assertFalse(self.path.exists())
        self.api.approved = True
        pending = self.post("poll")
        self.assertEqual(pending, {"site": self.site, "node": self.node})
        self.assertEqual(self.post("status")["pending"], pending)
        self.assertTrue(self.api.redeemed)
        self.assertEqual(self.post("poll"), pending)
        self.post("check", 400, **{**form, "site": "https://other.example.com"})
        self.assertEqual(self.api.checks, 0)
        self.post("check", 400, **form)
        self.api.ready = True
        form["site"] = pending["site"]
        review = self.post("check", **form)["review"]
        self.post("commit", 400, review="stale")
        self.assertFalse(self.path.exists())
        saved = self.post("commit", review=review)
        self.assertEqual(saved["target"], self.site + "/admin")
        self.assertEqual(self.api.checks, 3)
        self.post("commit", 400, review=review)
        self.assertTrue(self.wizard.session.committed.is_set())
        self.assertEqual(self.path.stat().st_mode & 0o077, 0)
        raw = self.path.read_text()
        for secret in (
            self.code,
            self.api.ticket["proof"],
            self.api.connection,
            self.token,
        ):
            self.assertFalse(secret in raw)
        model = configure.configure(native=True)
        self.assertEqual(model.errors(), [])
        for key, value in dict(
            form, api=self.api.origin, node=self.node, epoch=self.epoch
        ).items():
            self.assertEqual(model.get(key), value)
        for key, token in self.tokens.items():
            self.assertTrue(model.get(key) == token["value"])
        with (
            patch.object(web_install, "serve", side_effect=AssertionError),
            self.assertRaises(Issue),
        ):
            web_install.standalone("frontend", True)


if __name__ == "__main__":
    unittest.main()
