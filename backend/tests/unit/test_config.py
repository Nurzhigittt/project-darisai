from __future__ import annotations

import importlib.util

import pytest
from app.config import Settings
from pydantic import ValidationError

from tests.conftest import make_settings


def test_development_defaults_are_typed() -> None:
    settings = make_settings()
    assert settings.environment == "test"
    assert settings.signal_token_ttl_seconds == 3600
    assert settings.replay_token_ttl_seconds == 10800
    assert settings.cors_origin_list == [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]


def test_production_rejects_example_secrets() -> None:
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            app_base_url="https://daris.example",
            public_ws_url="wss://daris.example/ws",
            auto_seed=False,
        )


def test_production_rejects_http_and_seed() -> None:
    jwt_secret = "a1b2c3d4e5f6" * 6
    token_secret = "f6e5d4c3b2a1" * 6
    rate_secret = "1234567890ab" * 6
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            app_base_url="http://daris.example",
            public_ws_url="wss://daris.example/ws",
            auto_seed=False,
            jwt_secret=jwt_secret,
            token_signing_secret=token_secret,
            rate_limit_secret=rate_secret,
        )
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            app_base_url="https://daris.example",
            public_ws_url="wss://daris.example/ws",
            auto_seed=True,
            jwt_secret=jwt_secret,
            token_signing_secret=token_secret,
            rate_limit_secret=rate_secret,
        )


def test_production_requires_explicit_https_origins() -> None:
    secrets = {
        "jwt_secret": "a1b2c3d4e5f6" * 6,
        "token_signing_secret": "f6e5d4c3b2a1" * 6,
        "rate_limit_secret": "1234567890ab" * 6,
    }
    with pytest.raises(ValidationError, match="CORS_ORIGINS"):
        Settings(
            environment="production",
            app_base_url="https://daris.example",
            public_ws_url="wss://daris.example/ws",
            auto_seed=False,
            **secrets,
            cors_origins="*",
            ws_allowed_origins="https://daris.example",
        )


def test_production_requires_websocket_origin_validation() -> None:
    secrets = {
        "jwt_secret": "a1b2c3d4e5f6" * 6,
        "token_signing_secret": "f6e5d4c3b2a1" * 6,
        "rate_limit_secret": "1234567890ab" * 6,
    }
    with pytest.raises(ValidationError, match="WS_REQUIRE_ORIGIN_IN_PRODUCTION"):
        Settings(
            environment="production",
            app_base_url="https://daris.example",
            public_ws_url="wss://daris.example/ws",
            auto_seed=False,
            **secrets,
            cors_origins="https://daris.example",
            ws_allowed_origins="https://daris.example",
            ws_require_origin_in_production=False,
        )


def test_materials_defaults_match_the_design() -> None:
    s = make_settings()
    assert (s.materials_dir, s.materials_worker_mode) == (".materials", "external")
    assert (s.materials_max_attempts, s.materials_retry_base_seconds) == (4, 30)
    assert (s.materials_shutdown_grace_seconds, s.materials_stall_seconds) == (60, 900)
    assert (s.materials_pdf_max_bytes, s.materials_pdf_max_pages) == (52_428_800, 500)
    assert s.materials_pdf_chunk_chars == 900
    assert (s.materials_original_retention_hours, s.materials_failed_retention_hours) == (24, 168)
    assert (s.materials_fragment_retention_days, s.materials_max_per_lecture) == (0, 20)
    assert Settings.model_fields["rate_limit_upload_per_hour"].default == 30
    assert s.axiom_max_transcript_segments == 4_000


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("materials_max_attempts", 0),
        ("materials_pdf_chunk_chars", 100),
        ("materials_worker_mode", "sidecar"),
        ("axiom_max_transcript_segments", 20_001),
    ],
)
def test_materials_settings_reject_out_of_range_values(field: str, value: object) -> None:
    with pytest.raises(ValidationError):
        make_settings(**{field: value})


def test_pdf_stack_can_open_aes_encrypted_pdfs() -> None:
    assert importlib.util.find_spec("pypdf") is not None
    assert importlib.util.find_spec("cryptography") is not None  # AES + empty user password needs it
