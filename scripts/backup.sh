#!/bin/sh
# Dump the DärisAI PostgreSQL database (custom format) and verify the archive.
# Run daily in the `backup` Compose service, or manually with its env.
set -eu
umask 077

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
SCHEDULE_UTC="${BACKUP_SCHEDULE_UTC:-02:00}"

backup_once() {
	if [ -z "${DATABASE_URL:-}" ]; then
		echo "backup_error DATABASE_URL is not set" >&2
		return 1
	fi
	mkdir -p "$BACKUP_DIR"
	stamp="$(date -u +%Y%m%dT%H%M%SZ)"
	final="$BACKUP_DIR/daris-$stamp.dump"
	tmp="$BACKUP_DIR/.daris-$stamp.dump.tmp"
	rm -f "$tmp"
	pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl --compress=6 --file="$tmp"
	# A dump that cannot be listed is not a usable backup.
	pg_restore --list "$tmp" >/dev/null
	mv "$tmp" "$final"
	(
		cd "$BACKUP_DIR"
		sha256sum "$(basename "$final")" >"$(basename "$final").sha256"
	)
	find "$BACKUP_DIR" -type f -name 'daris-*.dump' -mtime "+$RETENTION_DAYS" -delete
	find "$BACKUP_DIR" -type f -name 'daris-*.dump.sha256' -mtime "+$RETENTION_DAYS" -delete
	echo "backup_ok file=$(basename "$final") bytes=$(wc -c <"$final" | tr -d ' ')"
}

if [ "${1:-}" = "--daemon" ]; then
	while :; do
		backup_once || echo "backup_error scheduled dump failed" >&2
		now="$(date -u +%s)"
		target="$(date -u -d "today $SCHEDULE_UTC" +%s 2>/dev/null || date -u -d "tomorrow $SCHEDULE_UTC" +%s)"
		if [ "$target" -le "$now" ]; then
			target="$(date -u -d "tomorrow $SCHEDULE_UTC" +%s)"
		fi
		sleep "$((target - now))"
	done
else
	backup_once
fi
