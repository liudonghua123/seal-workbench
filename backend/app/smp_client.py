"""SMP 签章 API 客户端：HMAC-SHA256 签名 + form-urlencoded 请求。

每次调用记录 Postman 风格的详细报文（参数、请求头、状态码、原始响应、耗时），
供前端「API 日志」面板展示；take 语义，取出即清空缓冲。
"""

from __future__ import annotations

import hashlib
import hmac
import json
import threading
import time
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import urlencode

import requests

SUCCESS_CODES = {"1", "00000"}

# 单条日志保留的响应字符上限（Base64 签名结果可能很大）。
RESPONSE_LOG_CAP = 20_000
# 参数值展示截断长度（file_data 等超大字段只展示前缀）。
PARAM_LOG_CAP = 200
# 全局日志缓冲上限（游标拉取模式：日志保留到被新日志挤出）。
API_LOGS_CAP = 200


class ApiLog(dict):
    """一条 SMP 调用日志（dict 便于直接 JSON 序列化）。"""


_api_logs: list[ApiLog] = []
_api_logs_lock = threading.Lock()
_log_seq = 0


def push_api_log(log: ApiLog) -> None:
    """记录一条日志；超出容量时丢弃最旧的。

    id 为单调递增序号，供客户端 ?since=<id> 增量拉取。
    """
    global _log_seq
    with _api_logs_lock:
        _log_seq += 1
        log["id"] = str(_log_seq)
        _api_logs.append(log)
        if len(_api_logs) > API_LOGS_CAP:
            del _api_logs[: len(_api_logs) - API_LOGS_CAP]


def api_logs_since(since: int) -> tuple[list[ApiLog], int]:
    """返回 id > since 的日志与最新游标；缓冲不清空（多客户端互不干扰）。"""
    with _api_logs_lock:
        logs = [log for log in _api_logs if int(log.get("id", 0)) > since]
        return logs, _log_seq


def latest_log_cursor() -> int:
    """当前最新游标（供前端 Clear 后跳位，避免历史被重新灌回）。"""
    with _api_logs_lock:
        return _log_seq


def _now_hms() -> str:
    return datetime.now().strftime("%H:%M:%S")


def _truncate(text: str, max_chars: int) -> str:
    if len(text) <= max_chars:
        return text
    return text[:max_chars] + "…"


def _request_view(body: dict[str, str]) -> dict[str, str]:
    """日志展示用的参数视图：长值（如 file_data Base64）截断。"""
    return {
        k: (v if len(v) <= PARAM_LOG_CAP else f"{v[:PARAM_LOG_CAP]}…[{len(v)} chars]")
        for k, v in body.items()
    }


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

    def _record(
        self,
        path: str,
        started: float,
        body: dict[str, str],
        headers: dict[str, str],
        http_status: int,
        response_headers: dict[str, str],
        response_text: str,
        error: str | None = None,
    ) -> None:
        """记录一次调用的完整报文。网络失败时 response 为错误说明。"""
        response = (
            _truncate(response_text, RESPONSE_LOG_CAP)
            if response_text
            else (error or "")
        )
        log = ApiLog(
            time=_now_hms(),
            method="POST",
            path=path,
            url=self.base + path,
            ok=error is None,
            http_status=http_status,
            elapsed_ms=round((time.monotonic() - started) * 1000),
            request_headers=headers,
            request=_request_view(body),
            response=response,
            response_size=len(response_text.encode("utf-8")),
            response_headers=response_headers,
        )
        push_api_log(log)

    def post(self, path: str, **params: Any) -> Any:
        started = time.monotonic()
        body = self._with_common(params)
        headers = {
            **self._headers(body),
            "Content-Type": "application/x-www-form-urlencoded",
        }
        try:
            response = requests.post(
                self.base + path,
                data=body,
                headers=headers,
                timeout=self.timeout,
            )
        except (requests.RequestException, ConnectionError) as exc:
            self._record(path, started, body, headers, 0, {}, "", error=f"{path} 请求失败: {exc}")
            raise SmpError(f"{path} 请求失败: {exc}") from exc

        response_headers = {
            key: ", ".join(response.headers.getlist(key)) if hasattr(response.headers, "getlist") else response.headers.get(key, "")
            for key in set(response.headers.keys())
        }
        text = response.text
        status = response.status_code
        try:
            data = self._parse(response, path)
        except SmpError as exc:
            self._record(
                path, started, body, headers, status, response_headers, text, error=str(exc),
            )
            raise
        self._record(path, started, body, headers, status, response_headers, text)
        return data

    def get(self, path: str, **params: Any) -> Any:
        started = time.monotonic()
        body = self._with_common(params)
        headers = self._headers(body)
        try:
            response = requests.get(
                self.base + path,
                params=body,
                headers=headers,
                timeout=self.timeout,
            )
        except (requests.RequestException, ConnectionError) as exc:
            self._record(path, started, body, headers, 0, {}, "", error=f"{path} 请求失败: {exc}")
            raise SmpError(f"{path} 请求失败: {exc}") from exc

        response_headers = {
            key: ", ".join(response.headers.getlist(key)) if hasattr(response.headers, "getlist") else response.headers.get(key, "")
            for key in set(response.headers.keys())
        }
        text = response.text
        status = response.status_code
        try:
            data = self._parse(response, path)
        except SmpError as exc:
            self._record(
                path, started, body, headers, status, response_headers, text, error=str(exc),
            )
            raise
        self._record(path, started, body, headers, status, response_headers, text)
        return data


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
