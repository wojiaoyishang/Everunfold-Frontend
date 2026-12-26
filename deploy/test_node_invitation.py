"""Invitation requests are server-to-server. Exercise the actual setup importer."""

import hashlib
import json
import secrets
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import configure
from connection_bundle import encode_bundle
from node_invitation import poll_invitation, submit_invitation


class InvitationTest(unittest.TestCase):
    def test_wait_then_import_without_showing_tokens(self):
        api = "https://api.example.com"
        site = "https://blog.example.com"
        node = "web-remote"
        suffix = hashlib.sha256(node.encode()).hexdigest()[:16].upper()
        payload = {
            "format": "everunfold-node-connection/v1",
            "source_epoch": str(uuid4()),
            "node_id": node,
            "backend_public_url": api,
            "tokens": {
                "inbound": {
                    "name": f"NEXTJS_TO_FASTAPI_NODE_{suffix}_TOKEN",
                    "value": secrets.token_urlsafe(32),
                },
                "outbound": {
                    "name": f"FASTAPI_TO_NEXTJS_NODE_{suffix}_TOKEN",
                    "value": secrets.token_urlsafe(32),
                },
            },
        }
        proof = secrets.token_urlsafe(32)
        secret = secrets.token_urlsafe(18)
        replies = [
            {
                "node_id": node,
                "invitation_id": "a" * 64,
                "proof": proof,
                "fingerprint": "ABCD-0123-EFAB",
                "expires_at": int(time.time()) + 300,
            },
            {"state": "pending"},
            {"state": "redeemed", "connection": encode_bundle(payload)},
            {"state": "redeemed", "connection": encode_bundle({**payload, "node_id": "other"})},
        ]
        with patch("node_invitation._post", side_effect=replies):
            ticket = submit_invitation(api, secret, site, "http://10.0.0.21:3000")
            self.assertNotIn(proof, repr(ticket))
            self.assertNotIn(secret, repr(ticket))
            self.assertIsNone(poll_invitation(ticket))
            encoded = poll_invitation(ticket)
            with self.assertRaises(ValueError):
                poll_invitation(ticket)
        with tempfile.TemporaryDirectory() as directory, patch.dict("os.environ", {}, clear=True):
            docker = Path(directory) / "docker"
            docker.mkdir()
            with patch.object(configure, "DOCKER", docker):
                model = configure.configure(native=True)
                field = next(item for item in model.fields if item.key == "connection_base64")
                model.edit(field, encoded)
                self.assertEqual(model.get("connection_base64"), "")
                self.assertEqual(model.errors(), [])
                model.save()
                self.assertNotIn(encoded, (docker.parent / "config.yaml").read_text())
                loaded = configure.configure(native=True)
                for key in ("inbound", "outbound"):
                    self.assertEqual(loaded.get(key), payload["tokens"][key]["value"])
                self.assertEqual(loaded.get("node"), node)
                self.assertEqual(loaded.get("api"), api)

    def test_untrusted_redirect_and_error_body_are_not_forwarded(self):
        code = secrets.token_urlsafe(18)
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                requests.append(self.path)
                self.send_response(302)
                self.send_header("Location", "/redirect")
                self.end_headers()
                self.wfile.write(json.dumps({"msg": code}).encode())

            do_GET = do_POST

            def log_message(self, *args):
                pass

        with HTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                api = f"http://127.0.0.1:{server.server_port}"
                site = "https://blog.example.com"
                for backend in (api, "http://api.example.com"):
                    with self.assertRaises(ValueError) as caught:
                        submit_invitation(backend, code, site, site)
                    self.assertNotIn(code, str(caught.exception))
                self.assertEqual(requests, ["/_nodes/invitations/submit"])
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
