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
	*://*) target="$target_arg" ;;
	*)
		if [ -z "${DATABASE_URL:-}" ]; then
			echo "restore_error DATABASE_URL is needed for a database-name target" >&2
			exit 2
		fi
		target="${DATABASE_URL%/*}/$target_arg"
		;;
esac
if [ ! -f "$archive" ]; then
	echo "restore_error backup file not found: $archive" >&2
	exit 1
fi
pg_restore --list "$archive" >/dev/null

case "$target" in
	*"/daris_restore"*|*"/daris_test"*) ;;
	*)
		if [ "${ALLOW_DESTRUCTIVE_RESTORE:-NO}" != "YES" ]; then
			echo "restore_error refusing non-test target; create daris_restore or set ALLOW_DESTRUCTIVE_RESTORE=YES" >&2
			exit 2
		fi
		;;
esac

pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error -d "$target" "$archive"
psql "$target" -v ON_ERROR_STOP=1 -Atc "SELECT extversion FROM pg_extension WHERE extname='vector';"
psql "$target" -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM schema_migrations;"
echo "restore_ok"
