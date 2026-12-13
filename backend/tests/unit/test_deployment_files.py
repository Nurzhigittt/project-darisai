from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import yaml
from app.config import Settings

ROOT = Path(__file__).resolve().parents[3]
MATERIALS_PATH = "/var/lib/daris/materials"


def _compose() -> dict[str, Any]:
    loaded = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))
    assert isinstance(loaded, dict)
    return loaded


def _materials_volume(service: dict[str, Any]) -> str:
    mounts = [v for v in service["volumes"] if str(v).endswith(f":{MATERIALS_PATH}")]
    assert len(mounts) == 1
    return str(mounts[0]).split(":")[0]


def test_worker_service_runs_the_worker_module_after_migrations() -> None:
    worker = _compose()["services"]["worker"]

    assert worker["command"] == ["python", "-m", "app.worker"]
    assert worker["depends_on"]["migrate"]["condition"] == "service_completed_successfully"
    assert worker["depends_on"]["db"]["condition"] == "service_healthy"
    assert worker["depends_on"]["redis"]["condition"] == "service_healthy"
    assert worker["restart"] == "unless-stopped"
    assert worker["env_file"] == [".env"]


def test_worker_service_outlasts_the_shutdown_grace_before_a_kill() -> None:
    # Docker sends SIGKILL after stop_grace_period (10 s unless set); the worker needs the
    # whole materials shutdown grace to finish an attempt or hand its claim back.
    worker = _compose()["services"]["worker"]
    grace = Settings.model_fields["materials_shutdown_grace_seconds"].default

    assert worker["stop_grace_period"] == "75s"
    assert grace + 10 <= 75


def test_worker_service_disables_the_http_healthcheck() -> None:
    assert _compose()["services"]["worker"]["healthcheck"] == {"disable": True}


def test_api_and_worker_share_one_named_materials_volume() -> None:
    compose = _compose()
    api, worker = compose["services"]["api"], compose["services"]["worker"]

    volume = _materials_volume(worker)
    assert _materials_volume(api) == volume
    assert volume in compose["volumes"]
    assert api["environment"]["MATERIALS_DIR"] == MATERIALS_PATH
    assert worker["environment"]["MATERIALS_DIR"] == MATERIALS_PATH


def test_dockerfile_creates_the_materials_directory_owned_by_daris() -> None:
    dockerfile = (ROOT / "backend" / "Dockerfile").read_text(encoding="utf-8")

    assert f"mkdir -p {MATERIALS_PATH}" in dockerfile
    assert "chown -R daris:daris /var/lib/daris" in dockerfile
    assert dockerfile.index(f"mkdir -p {MATERIALS_PATH}") < dockerfile.index("USER daris")


def test_env_example_mentions_every_materials_setting() -> None:
    example = (ROOT / ".env.example").read_text(encoding="utf-8")
    documented = set(re.findall(r"^#?\s*(MATERIALS_[A-Z_]+)=", example, flags=re.MULTILINE))
    declared = {n.upper() for n in Settings.model_fields if n.startswith("materials_")}

    assert declared <= documented
