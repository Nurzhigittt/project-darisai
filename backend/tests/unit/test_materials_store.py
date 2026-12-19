import hashlib
import os
import stat
import time
import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from app.materials.store import OriginalStore, UploadTooLarge


async def _chunks(*parts: bytes) -> AsyncIterator[bytes]:
    for part in parts:
        yield part


async def test_write_returns_size_hash_and_head(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path / "originals")
    data = os.urandom(3000)
    stored = await store.write(_chunks(data[:500], data[500:1200], data[1200:]), max_bytes=10_000)
    assert stored.size_bytes == 3000
    assert stored.sha256 == hashlib.sha256(data).hexdigest()
    assert stored.head == data[:1024]
    assert store.exists(stored.key)
    assert store.path(stored.key).read_bytes() == data


@pytest.mark.skipif(os.name == "nt", reason="POSIX mode bits are not enforced on Windows")
async def test_files_are_private(tmp_path: Path) -> None:
    old = os.umask(0o000)
    try:
        store = OriginalStore(tmp_path / "a" / "originals")
        stored = await store.write(_chunks(b"x"), max_bytes=10)
    finally:
        os.umask(old)
    assert stat.S_IMODE(store.path(stored.key).parent.stat().st_mode) == 0o700
    assert stat.S_IMODE(store.path(stored.key).stat().st_mode) == 0o600


async def test_exceeding_the_ceiling_stops_mid_stream_and_leaves_nothing(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path / "originals")
    produced = 0

    async def gen() -> AsyncIterator[bytes]:
        nonlocal produced
        for _ in range(100):
            produced += 1
            yield b"a" * 65536

    with pytest.raises(UploadTooLarge):
        await store.write(gen(), max_bytes=100_000)
    assert produced == 2
    assert list((tmp_path / "originals").iterdir()) == []


async def test_write_empty_stream_returns_size_zero(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path / "originals")
    stored = await store.write(_chunks(), max_bytes=10)
    assert stored.size_bytes == 0
    assert stored.head == b""
    assert stored.sha256 == hashlib.sha256(b"").hexdigest()


def test_path_rejects_traversal(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    for bad in ("../x.bin", "a/b.bin", "x.txt"):
        with pytest.raises(ValueError):
            store.path(bad)


async def test_delete_is_idempotent(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    stored = await store.write(_chunks(b"abc"), max_bytes=10)
    store.delete(stored.key)
    store.delete(stored.key)
    assert not store.exists(stored.key)


async def test_sweep_removes_only_unknown_files_older_than_the_age(tmp_path: Path) -> None:
    store = OriginalStore(tmp_path)
    known = await store.write(_chunks(b"k"), max_bytes=10)
    young = await store.write(_chunks(b"y"), max_bytes=10)
    old = await store.write(_chunks(b"o"), max_bytes=10)
    old_known = await store.write(_chunks(b"z"), max_bytes=10)
    stale_tmp = tmp_path / f".upload-{uuid.uuid4()}.tmp"
    stale_tmp.write_bytes(b"half")
    fresh_tmp = tmp_path / f".upload-{uuid.uuid4()}.tmp"
    fresh_tmp.write_bytes(b"half")
    past = time.time() - 7200
    for path in (store.path(old.key), store.path(old_known.key), stale_tmp):
        os.utime(path, (past, past))

    removed = store.sweep_orphans({known.key, old_known.key}, older_than_seconds=3600)

    assert removed == [old.key]
    assert store.exists(known.key) and store.exists(young.key) and store.exists(old_known.key)
    assert not store.exists(old.key)
    assert not stale_tmp.exists()
    assert fresh_tmp.exists()
