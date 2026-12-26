"""Server-side client for the independent frontend setup wizard.

Keep InvitationTicket in memory. Display node_id, fingerprint and expires_at
(Unix seconds) only. Poll every 3 seconds. On success feed the returned Base64
directly to the existing connection_base64 field. Never echo it to the browser.
"""

import hashlib
import json
import re
import time
from dataclasses import dataclass, field
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from config_validation import identifier, private_receiver_url, public_url
from connection_bundle import decode_bundle


@dataclass(frozen=True, slots=True)
class InvitationTicket:
    backend_url: str
    invitation_id: str = field(repr=False)
    node_id: str
    fingerprint: str
    expires_at: int
    proof: str = field(repr=False)


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _post(backend_url: str, action: str, payload: dict) -> dict:
    request = Request(
        backend_url + "/_nodes/invitations/" + action,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        # A redirect, proxy or arbitrary error body must not receive/expose the code.
        with build_opener(ProxyHandler({}), _NoRedirect()).open(request, timeout=8) as response:
            raw = response.read(100_001)
            if len(raw) <= 100_000:
                result = json.loads(raw)
                if (
                    isinstance(result, dict)
                    and result.get("success") is True
                    and isinstance(result.get("data"), dict)
                ):
                    return result["data"]
    except HTTPError as exc:
        exc.close()
        message = {
            404: "邀请码无效或已失效，请核对后端发布地址、节点控制台和邀请码。",
            409: "节点已存在或邀请状态已变更，请在后端核对节点。",
            410: "邀请已过期、已撤销或已使用，请重新申请。",
            422: "请核对邀请码、前端发布地址和接收器根地址。",
            429: "请求过于频繁，请稍后重试。",
        }.get(exc.code, "后端暂时无法处理邀请，请检查节点控制台和 HTTPS 配置。")
        raise ValueError(message) from None
    except (OSError, ValueError, HTTPException, RecursionError):
        raise ValueError("无法读取邀请结果，请核对后端发布地址和 HTTPS 证书。") from None
    raise ValueError("后端返回的邀请结果无效。")


def submit_invitation(
    backend_url: str, code: str, site_url: str, receiver_url: str
) -> InvitationTicket:
    """Submit once, then show the fingerprint to the operator for confirmation."""
    backend_url, site_url, receiver_url = (
        value.strip().rstrip("/") for value in (backend_url, site_url, receiver_url)
    )
    if not public_url(backend_url) or not public_url(site_url) or len(backend_url) > 2048:
        raise ValueError("前后端发布地址需为 HTTPS 根地址，本机调试可使用回环 HTTP。")
    if not private_receiver_url(receiver_url):
        raise ValueError("请填写后端可达的 HTTPS 或可信私网接收器根地址。")
    if not re.fullmatch(r"[A-Za-z0-9_-]{24}", code.strip()):
        raise ValueError("请粘贴完整的节点邀请码。")
    result = _post(
        backend_url,
        "submit",
        {"code": code.strip(), "site_url": site_url, "receiver_url": receiver_url},
    )
    try:
        ticket = InvitationTicket(backend_url=backend_url, **result)
        if (
            identifier(ticket.node_id)
            and re.fullmatch(r"[0-9a-f]{64}", ticket.invitation_id)
            and re.fullmatch(r"[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}", ticket.fingerprint)
            and re.fullmatch(r"[A-Za-z0-9_-]{43}", ticket.proof)
            and isinstance(ticket.expires_at, int)
            and ticket.expires_at > time.time()
        ):
            return ticket
    except TypeError:
        pass
    raise ValueError("后端返回的邀请内容无效或已过期。")


def poll_invitation(ticket: InvitationTicket) -> str | None:
    """Return None while pending. A successful exchange can only happen once."""
    if ticket.expires_at <= time.time():
        raise ValueError("邀请已过期，请重新申请。")
    result = _post(
        ticket.backend_url, "poll", {"proof": ticket.proof, "invitation_id": ticket.invitation_id}
    )
    if result.get("state") == "pending":
        return None
    encoded = result.get("connection")
    if result.get("state") == "redeemed" and isinstance(encoded, str):
        bundle = decode_bundle(encoded)
        names = bundle["tokens"]
        suffix = hashlib.sha256(ticket.node_id.encode()).hexdigest()[:16].upper()
        if (
            bundle["node_id"] == ticket.node_id
            and bundle["backend_public_url"] == ticket.backend_url
            and names["inbound"]["name"] == f"NEXTJS_TO_FASTAPI_NODE_{suffix}_TOKEN"
            and names["outbound"]["name"] == f"FASTAPI_TO_NEXTJS_NODE_{suffix}_TOKEN"
        ):
            return encoded
    raise ValueError("后端返回的配对信息与申请不符。")
