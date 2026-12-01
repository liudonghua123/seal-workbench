"""电子签章工作台 API。"""

from __future__ import annotations

import base64
from io import BytesIO
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import AliasChoices, BaseModel, Field

from .config import CONFIG_KEYS, settings
from .smp_client import SmpClient, SmpError, api_logs_since, latest_log_cursor, normalize_image, strip_data_url

app = FastAPI(title="Seal Workbench API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SmpConfig(BaseModel):
    """前端覆盖值；留空表示使用后端 .env 中的默认值。"""

    base_url: str | None = None
    app_key: str | None = None
    app_secret: str | None = None


class SealRequest(SmpConfig):
    user_id: str | None = None
    extend_identifier: str | None = None
    organization_id: str | None = None
    tag_name: str | None = None


class Placement(BaseModel):
    # 前端画布状态使用 camelCase，SMP 内部使用 snake_case；两者均接受。
    seal_id: str = Field(validation_alias=AliasChoices("seal_id", "sealId"))
    seal_name: str | None = Field(default=None, validation_alias=AliasChoices("seal_name", "sealName"))
    seal_type: str = Field(default="official_seal", validation_alias=AliasChoices("seal_type", "sealType"))
    page: int = 1
    x: float = Field(..., description="印章中心在渲染画布中的 X 坐标（CSS 像素）")
    y: float = Field(..., description="印章中心在渲染画布中的 Y 坐标（CSS 像素）")
    width: float
    height: float
    page_width: float = Field(..., description="PDF 页面原始宽度（pt）")
    page_height: float = Field(..., description="PDF 页面原始高度（pt）")
    display_width: float = Field(..., description="页面渲染后的显示宽度（CSS 像素）")
    display_height: float = Field(..., description="页面渲染后的显示高度（CSS 像素）")
    print_height: str | None = None
    append_date: str = "no"


class SignRequest(SmpConfig):
    file_data: str = Field(..., description="PDF Base64，可带 data URL 前缀")
    file_name: str = "document.pdf"
    doc_number: str
    doc_title: str
    description: str | None = None
    operator: str | None = None
    user_id: str | None = None
    extend_identifier: str | None = None
    sms_id: str | None = None
    evidence_event_id: str | None = None
    cert_serialnumber: str | None = None
    placements: list[Placement]


class MessageVerifyRequest(SmpConfig):
    plaintext: str
    signature_value: str


class PdfVerifyRequest(BaseModel):
    file_data: str


def _effective(request: BaseModel) -> dict[str, str]:
    """前端非空覆盖值优先，其余字段回落到后端 .env。"""
    overrides = request.model_dump(include=set(CONFIG_KEYS), exclude_none=True)
    return settings.effective(overrides)


def _client(config: dict[str, str]) -> SmpClient:
    if not config["base_url"].startswith(("http://", "https://")):
        raise HTTPException(400, "base_url 必须以 http:// 或 https:// 开头（.env 或前端设置）")
    if not config["app_key"] or not config["app_secret"]:
        raise HTTPException(400, "app_key 与 app_secret 不能为空（.env 或前端设置）")
    return SmpClient(config["base_url"], config["app_key"], config["app_secret"])


def _as_list(value: Any) -> list[dict[str, Any]]:
    if not value:
        return []
    if isinstance(value, dict):
        return [value]
    return [item for item in value if isinstance(item, dict)]


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
def get_config() -> dict[str, Any]:
    """返回 .env 默认值的公开视图；app_secret 只返回是否已配置。"""
    return settings.public_view()


@app.get("/api/logs")
def get_api_logs(since: int = 0) -> dict[str, Any]:
    """增量拉取 SMP 调用日志：返回 id > since 的日志与最新游标。

    缓冲不清空，多客户端（多标签页）各自用游标跟进互不干扰。
    """
    logs, cursor = api_logs_since(since)
    return {"logs": logs, "cursor": cursor}


@app.get("/api/logs/cursor")
def get_log_cursor() -> dict[str, int]:
    """当前最新游标；前端 Clear 后跳到这里，历史不再灌回。"""
    return {"cursor": latest_log_cursor()}


@app.post("/api/seals")
def list_seals(request: SealRequest) -> dict[str, Any]:
    config = _effective(request)
    client = _client(config)
    params: dict[str, Any] = {"need_image": "yes", "need_SESeal": "no"}
    if config["organization_id"]:
        params["organization_id"] = config["organization_id"]
    elif config["user_id"]:
        params["user_id"] = config["user_id"]
    elif config["extend_identifier"]:
        params["extend_identifier"] = config["extend_identifier"]
    elif config["tag_name"]:
        params["tag_name"] = config["tag_name"]
    else:
        raise HTTPException(400, "请至少填写 organization_id / user_id / extend_identifier / tag_name")

    try:
        official = client.post("/api/sealflow/image/official-seal", **params)
        groups = ("official_seal", "in_org", "person_of", "tag_of")
        seals: list[dict[str, Any]] = []
        seen: set[str] = set()
        for group in groups:
            for item in _as_list(official.get(group) if isinstance(official, dict) else None):
                seal_id = item.get("official_seal_id")
                if not seal_id or seal_id in seen:
                    continue
                seen.add(seal_id)
                seals.append({
                    "id": seal_id,
                    "name": item.get("seal_name") or seal_id,
                    "type": "official_seal",
                    "image": normalize_image(item.get("image")),
                    "organization": item.get("organization_name"),
                    "enabled": item.get("enabled", "yes") != "no",
                })

        if config["user_id"] or config["extend_identifier"]:
            person_params = {
                "user_id": config["user_id"],
                "extend_identifier": config["extend_identifier"],
            }
            person_data = client.post("/api/sealflow/image/person-signature", **person_params)
            for item in _as_list(person_data):
                seal_id = item.get("person_signature_id")
                if not seal_id or seal_id in seen:
                    continue
                seen.add(seal_id)
                seals.append({
                    "id": seal_id,
                    "name": item.get("name") or "个人签字",
                    "type": "person_signature",
                    "image": normalize_image(item.get("image")),
                    "enabled": True,
                })
    except SmpError as exc:
        raise HTTPException(502, str(exc)) from exc

    return {"seals": seals}


def _position_rule(placement: Placement, user_id: str) -> dict[str, Any]:
    scale_x = placement.page_width / placement.display_width if placement.display_width else 1
    scale_y = placement.page_height / placement.display_height if placement.display_height else 1
    pdf_x = placement.x * scale_x
    pdf_y_top = placement.y * scale_y
    pdf_y_bottom = placement.page_height - pdf_y_top
    rule: dict[str, Any] = {
        "type": "position",
        "page": str(placement.page),
        "positionX": str(round(pdf_x)),
        "positionY": str(round(pdf_y_bottom)),
        "xy_origin": "lower_left",
        "seal_position_point": "center",
        "seal_type": placement.seal_type,
        "append_date": placement.append_date or "no",
    }
    if placement.print_height:
        rule["print_height"] = placement.print_height
    if placement.seal_type == "person_signature":
        # 文件签章接口不读取 person_signature_id：个人章按 rules[].user_id
        # 定位签章所属人，再取其默认签字。
        rule["user_id"] = user_id
    else:
        rule["official_seal_id"] = placement.seal_id
    return rule


@app.post("/api/sign")
def sign_document(request: SignRequest) -> dict[str, Any]:
    if not request.placements:
        raise HTTPException(400, "请至少放置一枚印章")
    config = _effective(request)
    client = _client(config)
    file_data = strip_data_url(request.file_data)
    extension = request.file_name.rsplit(".", 1)[-1].lower() if "." in request.file_name else "pdf"

    # 个人章 rule 需要 user_id（签章所属人账号）；缺失时报 400 提示。
    person_placements = [p for p in request.placements if p.seal_type == "person_signature"]
    if person_placements and not config["user_id"]:
        raise HTTPException(400, "个人章需要在设置中填写 user_id（签章所属人账号）")
    rules = [_position_rule(p, config["user_id"]) for p in request.placements]

    params: dict[str, Any] = {
        "file_data": file_data,
        "file_extension": extension,
        "doc_number": request.doc_number,
        "doc_title": request.doc_title,
        "description": request.description,
        "operator": request.operator or config["user_id"] or config["app_key"],
        "sms_id": request.sms_id,
        "evidence_event_id": request.evidence_event_id,
        "cert_serialnumber": request.cert_serialnumber,
        "rules": rules,
    }
    # 外层 user_id/extend_identifier 仅用于操作/授权校验场景，个人章定位靠 rules[].user_id。
    if config["user_id"]:
        params["user_id"] = config["user_id"]
    if config["extend_identifier"]:
        params["extend_identifier"] = config["extend_identifier"]
    try:
        data = client.post("/api/sealflow/file/signature", **params)
    except SmpError as exc:
        raise HTTPException(502, str(exc)) from exc

    return {
        "signed_doc": data.get("signed_doc") if isinstance(data, dict) else None,
        "file_id": data.get("file_id") if isinstance(data, dict) else None,
        "stored_filename": data.get("stored_filename") if isinstance(data, dict) else None,
    }


@app.post("/api/verify/message")
def verify_message(request: MessageVerifyRequest) -> dict[str, Any]:
    client = _client(_effective(request))
    try:
        data = client.post(
            "/api/sealflow/message/verify",
            plaintext=request.plaintext,
            signature_value=request.signature_value,
        )
    except SmpError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"valid": bool(data.get("valid")) if isinstance(data, dict) else False}


@app.post("/api/verify/pdf")
def verify_pdf(request: PdfVerifyRequest) -> dict[str, Any]:
    try:
        from pyhanko.pdf_utils.reader import PdfFileReader
        from pyhanko.sign.validation import validate_pdf_signature
    except ImportError as exc:
        raise HTTPException(
            501,
            "PDF 数字签名验签需要可选依赖 pyhanko：uv sync --extra verify",
        ) from exc

    try:
        raw = base64.b64decode(strip_data_url(request.file_data))
        reader = PdfFileReader(BytesIO(raw))
        signatures = []
        for embedded in reader.embedded_signatures:
            status = validate_pdf_signature(embedded)
            cert = getattr(status, "signer_certificate", None)
            signatures.append({
                "valid": bool(getattr(status, "valid", False)),
                "trusted": bool(getattr(status, "trusted", False)),
                "signer": cert.subject.rfc4514_string() if cert else None,
                "summary": getattr(status, "summary", lambda: ())(),
            })
        return {
            "valid": bool(signatures) and all(s["valid"] for s in signatures),
            "signatures": signatures,
        }
    except Exception as exc:
        raise HTTPException(400, f"PDF 验签失败: {exc}") from exc
