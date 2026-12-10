"""Private on-disk store for uploaded originals (never served by any endpoint)."""

import asyncio
import contextlib
import hashlib
import os
import re
import time
import uuid
from collections.abc import AsyncIterator, Collection
from dataclasses import dataclass
from pathlib import Path

_KEY = re.compile(r"^[0-9a-f-]{36}\.bin$")
_HEAD_BYTES = 1024
_TMP_PREFIX = ".upload-"
_TMP_SUFFIX = ".tmp"


class UploadTooLarge(Exception):
    """The uploaded stream crossed the configured byte ceiling."""


@dataclass(frozen=True)
class StoredFile:
    key: str
    size_bytes: int
    sha256: str
    head: bytes


class OriginalStore:
    def __init__(self, root: Path) -> None:
        self._root = root
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        root.chmod(0o700)

    async def write(self, chunks: AsyncIterator[bytes], *, max_bytes: int) -> StoredFile:
        tmp = self._root / f"{_TMP_PREFIX}{uuid.uuid4()}{_TMP_SUFFIX}"
        key = f"{uuid.uuid4()}.bin"
        digest = hashlib.sha256()
        head = bytearray()
        size = 0
        fd = await asyncio.to_thread(os.open, tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(fd, "wb") as handle:
                async for chunk in chunks:
                    size += len(chunk)
                    if size > max_bytes:
                        raise UploadTooLarge
                    digest.update(chunk)
                    if len(head) < _HEAD_BYTES:
                        head += chunk[: _HEAD_BYTES - len(head)]
                    await asyncio.to_thread(handle.write, chunk)
                await asyncio.to_thread(handle.flush)
                await asyncio.to_thread(os.fsync, handle.fileno())
            await asyncio.to_thread(os.replace, tmp, self._root / key)
        except BaseException:
            with contextlib.suppress(FileNotFoundError):
                await asyncio.to_thread(tmp.unlink)
            raise
        return StoredFile(key=key, size_bytes=size, sha256=digest.hexdigest(), head=bytes(head))

    def path(self, key: str) -> Path:
        if not _KEY.fullmatch(key):
            raise ValueError("invalid original key")
        return self._root / key

    def exists(self, key: str) -> bool:
        return self.path(key).is_file()

    def delete(self, key: str) -> None:
        self.path(key).unlink(missing_ok=True)

    def sweep_orphans(self, known_keys: Collection[str], *, older_than_seconds: int) -> list[str]:
        """Delete unknown originals older than the age; also drop stale temporary files.

        Returns the keys of the deleted originals (temporary files have no key).
        """
        cutoff = time.time() - older_than_seconds
        known = set(known_keys)
        removed: list[str] = []
        for entry in self._root.iterdir():
            is_original = _KEY.fullmatch(entry.name) is not None
            is_tmp = entry.name.startswith(_TMP_PREFIX) and entry.name.endswith(_TMP_SUFFIX)
            if not (is_original or is_tmp) or (is_original and entry.name in known):
                continue
            try:
                if not entry.is_file() or entry.stat().st_mtime >= cutoff:
                    continue
                entry.unlink()
            except FileNotFoundError:
                continue
            if is_original:
                removed.append(entry.name)
        return removed
