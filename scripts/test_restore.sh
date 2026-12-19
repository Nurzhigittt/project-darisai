#!/bin/sh
set -eu
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export PATH="$dir:$PATH" DATABASE_URL=postgresql://localhost/daris
export CALLS="$dir/calls"
printf '#!/bin/sh\necho "$*" >> "$CALLS"\n' > "$dir/pg_restore"
cp "$dir/pg_restore" "$dir/psql"
chmod +x "$dir/pg_restore" "$dir/psql"
dump="$dir/data.dump"
echo archive > "$dump"
reject() {
  if sh scripts/restore.sh "$dump" "$1" || [ -e "$CALLS" ]; then exit 1; fi
}
reject daris_test
sha256sum "$dump" > "$dump.sha256"
for bad in daris_test_prod daris_restore2 'postgresql://host/prod?dbname=daris_test' 'postgresql://host/daris_test?dbname=prod' 'postgresql://host/daris_test/prod' 'postgresql://host/daris_test%2Fprod'; do
  reject "$bad"
done
echo changed >> "$dump"
reject daris_restore
sha256sum "$dump" > "$dump.sha256"
sh scripts/restore.sh "$dump" daris_restore
grep -q -- '--clean' "$CALLS"
