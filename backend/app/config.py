"""后端配置：默认从 backend/.env 读取，前端设置仅作为覆盖值。"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"

CONFIG_KEYS = (
    "base_url",
    "app_key",
    "app_secret",
    "user_id",
    "extend_identifier",
    "organization_id",
    "tag_name",
)


def _env_alias(name: str) -> AliasChoices:
    upper = name.upper()
    return AliasChoices(upper, f"SMP_{upper}")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    base_url: str = Field("", validation_alias=_env_alias("base_url"))
    app_key: str = Field("", validation_alias=_env_alias("app_key"))
    app_secret: str = Field("", validation_alias=_env_alias("app_secret"))
    user_id: str = Field("", validation_alias=_env_alias("user_id"))
    extend_identifier: str = Field("", validation_alias=_env_alias("extend_identifier"))
    organization_id: str = Field("", validation_alias=_env_alias("organization_id"))
    tag_name: str = Field("", validation_alias=_env_alias("tag_name"))

    def defaults(self) -> dict[str, str]:
        return {key: getattr(self, key) for key in CONFIG_KEYS}

    def effective(self, overrides: dict[str, Any] | None = None) -> dict[str, str]:
        """合并配置：非空覆盖值优先，否则使用 .env 默认值。"""
        values = self.defaults()
        for key, value in (overrides or {}).items():
            if key in values and value not in (None, ""):
                values[key] = str(value).strip()
        return values

    def public_view(self) -> dict[str, Any]:
        """供前端展示：不返回 app_secret 明文。"""
        values = self.defaults()
        return {
            "values": {**values, "app_secret": ""},
            "configured": {key: bool(value) for key, value in values.items()},
            "env_file": str(ENV_FILE),
        }


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
