#!/bin/sh
# Restore a verified custom-format dump into an explicitly named target URL.
# Refuses destructive targets unless ALLOW_DESTRUCTIVE_RESTORE=YES is set.
set -eu

if [ "$#" -ne 2 ]; then
	echo "usage: restore.sh <backup.dump> <target-database-name-or-url>" >&2
	exit 2
fi
archive="$1"
target_arg="$2"
case "$target_arg" in
    postgres://*|postgresql://*) target="$target_arg" ;;
    *)
        case "$target_arg" in
            ""|*[!a-zA-Z0-9_]*) echo "restore_error invalid database name" >&2; exit 2 ;;
        esac
        : "${DATABASE_URL:?DATABASE_URL required for a database name}"
        target="${DATABASE_URL%/*}/$target_arg" ;;

esac
# Accept only one authority and a plain identifier. Options can override dbname.
case "$target" in
    *[?#]*|*[[:space:]]*) echo "restore_error ambiguous URL" >&2; exit 2 ;;
esac
if ! printf '%s\n' "$target" | LC_ALL=C grep -Eq '^postgres(ql)?://[^/]+/[A-Za-z_][A-Za-z0-9_]{0,62}$'; then
    echo "restore_error invalid target" >&2
    exit 2
fi
case "${target##*/}" in
    daris_restore|daris_test) ;;
    *) [ "${ALLOW_DESTRUCTIVE_RESTORE:-NO}" = YES ] || {
        echo "restore_error refusing non-test target" >&2
        exit 2
    } ;;
esac
case "$archive" in /*) ;; *) archive="./$archive" ;; esac
[ -f "$archive" ] && [ -f "$archive.sha256" ] || exit 1
expected=$(awk 'NR==1 {print $1} END {if (NR!=1) exit 1}' "$archive.sha256")
actual=$(sha256sum < "$archive")
[ "$expected" = "${actual%% *}" ] || { echo "restore_error checksum mismatch" >&2; exit 1; }
pg_restore --list "$archive" >/dev/null

pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error -d "$target" "$archive"
psql "$target" -v ON_ERROR_STOP=1 -Atc "SELECT extversion FROM pg_extension WHERE extname='vector';"
psql "$target" -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM schema_migrations;"
echo "restore_ok"
