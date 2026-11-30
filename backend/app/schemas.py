from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from .security import normalize_email, normalize_nfc

ProgressStatus = Literal["done", "skipped", "todo"]
SavedStatus = Literal["done", "skipped"]


class PendingItem(BaseModel):
    item_id: str = Field(..., min_length=3, max_length=120)
    status: ProgressStatus


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    email: str = Field(..., min_length=5, max_length=180)
    password: str = Field(..., min_length=8, max_length=128)
    organization: str = Field(default="", max_length=120)
    pending_item: PendingItem | None = None

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        cleaned = normalize_nfc(value)
        if len(cleaned) < 2:
            raise ValueError("Họ và tên cần ít nhất 2 ký tự.")
        return cleaned

    @field_validator("organization")
    @classmethod
    def clean_org(cls, value: str) -> str:
        return normalize_nfc(value)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return normalize_email(value)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=180)
    password: str = Field(..., min_length=1, max_length=128)
    pending_item: PendingItem | None = None

    @field_validator("email")
    @classmethod
    def clean_email(cls, value: str) -> str:
        return normalize_email(value)


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=100)
    organization: str = Field(default="", max_length=120)

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str) -> str:
        cleaned = normalize_nfc(value)
        if len(cleaned) < 2:
            raise ValueError("Họ và tên cần ít nhất 2 ký tự.")
        return cleaned

    @field_validator("organization")
    @classmethod
    def clean_org(cls, value: str) -> str:
        return normalize_nfc(value)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class ItemProgressRequest(BaseModel):
    item_id: str = Field(..., min_length=3, max_length=120)
    status: ProgressStatus


class BulkProgressRequest(BaseModel):
    updates: dict[str, ProgressStatus] = Field(..., max_length=300)

    @field_validator("updates")
    @classmethod
    def validate_item_keys(cls, value: dict[str, ProgressStatus]) -> dict[str, ProgressStatus]:
        for key in value:
            if not (3 <= len(key) <= 120):
                raise ValueError("Mã mục checklist không hợp lệ.")
        return value


class ResetProgressRequest(BaseModel):
    category_slug: str | None = Field(default=None, max_length=64)


class AdminLoginRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)
