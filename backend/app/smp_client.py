"""SMP 签章 API 客户端：HMAC-SHA256 签名 + form-urlencoded 请求。"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import uuid
from typing import Any
from urllib.parse import urlencode

import requests

SUCCESS_CODES = {"1", "00000"}


class SmpError(RuntimeError):
    """SMP 接口返回业务失败。"""


def fmt(value: Any) -> str:
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    return str(value)


class SmpClient:
    def __init__(self, base_url: str, app_key: str, app_secret: str, timeout: int = 60):
        self.base = base_url.rstrip("/")
        self.app_key = app_key
        self.app_secret = app_secret.encode("utf-8")
        self.timeout = timeout

    def _with_common(self, params: dict[str, Any]) -> dict[str, str]:
        body = {k: v for k, v in params.items() if v is not None and v != ""}
        body.setdefault("nonce", uuid.uuid4().hex)
        body.setdefault("timestamp", str(int(time.time() * 1000)))
        return {str(k): fmt(v) for k, v in body.items()}

    def _signature(self, body: dict[str, str]) -> str:
        raw = "&".join(f"{k}={body[k]}" for k in sorted(body))
        return hmac.new(self.app_secret, raw.encode("utf-8"), hashlib.sha256).hexdigest().upper()

    def _headers(self, body: dict[str, str]) -> dict[str, str]:
        return {
            "Content-AppKey": self.app_key,
            "Content-Signature": self._signature(body),
            "Accept": "application/json",
        }

    def _parse(self, response: requests.Response, path: str) -> Any:
        try:
            response.raise_for_status()
            payload = response.json()
        except ValueError as exc:
            raise SmpError(f"{path} 返回非 JSON: {response.text[:200]}") from exc
        except requests.HTTPError as exc:
            raise SmpError(f"{path} HTTP {response.status_code}: {response.text[:200]}") from exc
        code = str(payload.get("code", ""))
        if code not in SUCCESS_CODES:
            raise SmpError(f"{path} 调用失败 [{code}]: {payload.get('msg', '')}")
        return payload.get("data", payload)

    def post(self, path: str, **params: Any) -> Any:
        body = self._with_common(params)
        response = requests.post(
            self.base + path,
            data=body,
            headers=self._headers(body),
            timeout=self.timeout,
        )
        return self._parse(response, path)

    def get(self, path: str, **params: Any) -> Any:
        body = self._with_common(params)
        response = requests.get(
            self.base + path,
            params=body,
            headers=self._headers(body),
            timeout=self.timeout,
        )
        return self._parse(response, path)


def normalize_image(value: str | None) -> str | None:
    """把 SMP 返回的图片 Base64 规范成 data URL。"""
    if not value:
        return None
    if value.startswith("data:"):
        return value
    compact = "".join(value.split())
    return f"data:image/png;base64,{compact}"


def strip_data_url(value: str) -> str:
    return value.split(",", 1)[1] if value.startswith("data:") and "," in value else value
