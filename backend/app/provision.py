"""Operator-only professor provisioning and invite-code rotation.

Run inside the private backend container/network, never through a public route:

    python -m app.provision --name "Professor Name"
    python -m app.provision --rotate-professor-id <uuid>
    printf '%s\n' "$NEW_INVITE" | python -m app.provision --name ... --invite-code-stdin

Only the keyed invite hash is stored. When no invite is supplied, a random
high-entropy invite is printed once to stdout; it is never written to logs,
PostgreSQL in plaintext, or a file by this command.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import secrets
import sys
from uuid import UUID

from app.config import Settings
from app.db import Database
from app.security import hash_invite_code, normalize_invite_code


def _new_invite() -> str:
    return "DARIS-" + secrets.token_urlsafe(18)


def _read_invite(from_stdin: bool) -> str:
    if from_stdin:
        value = sys.stdin.readline().strip()
    elif sys.stdin.isatty():
        value = getpass.getpass("Invite code (leave empty to generate one): ").strip()
        if not value:
            return _new_invite()
    else:
        return _new_invite()
    if len(normalize_invite_code(value)) < 16:
        raise SystemExit("The invite code must contain at least 16 non-space characters.")
    return value


async def _run(settings: Settings, args: argparse.Namespace) -> int:
    invite = _read_invite(args.invite_code_stdin)
    database = Database(settings)
    await database.connect()
    try:
        digest = hash_invite_code(settings, invite)
        if args.rotate_professor_id is not None:
            existing = await database.fetchval(
                "SELECT id FROM professors WHERE id = $1", args.rotate_professor_id
            )
            if existing is None:
                raise SystemExit("Professor not found.")
            if args.name:
                await database.execute(
                    "UPDATE professors SET name = $2, invite_code_hash = $3 WHERE id = $1",
                    args.rotate_professor_id,
                    args.name.strip(),
                    digest,
                )
            else:
                await database.execute(
                    "UPDATE professors SET invite_code_hash = $2 WHERE id = $1",
                    args.rotate_professor_id,
                    digest,
                )
            print(f"Rotated invite for professor {args.rotate_professor_id}.")
            print("New invite code (shown once; store it in a secret manager):")
            print(invite)
            return 0
        if not args.name or not args.name.strip():
            raise SystemExit("--name is required when creating a professor.")
        duplicate = await database.fetchval(
            "SELECT id FROM professors WHERE invite_code_hash = $1", digest
        )
        if duplicate is not None:
            raise SystemExit("That invite code is already assigned. Use --rotate-professor-id.")
        professor_id = await database.fetchval(
            "INSERT INTO professors (name, invite_code_hash) VALUES ($1, $2) RETURNING id",
            args.name.strip(),
            digest,
        )
        print(f"Provisioned professor {professor_id}.")
        print("Invite code (shown once; store it in a secret manager):")
        print(invite)
        return 0
    finally:
        await database.disconnect()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--name", default=None)
    parser.add_argument("--rotate-professor-id", type=UUID, default=None)
    parser.add_argument(
        "--invite-code-stdin",
        action="store_true",
        help="read an operator-chosen invite code from stdin instead of generating one",
    )
    args = parser.parse_args()
    raise SystemExit(asyncio.run(_run(Settings(), args)))


if __name__ == "__main__":
    main()
