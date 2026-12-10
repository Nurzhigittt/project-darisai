#!/usr/bin/env bash
# Regenerates the PDF fixtures from src/. Real LibreOffice output, not hand-built PDFs.
# Generated with LibreOffice 7.4.7.2 (debian:bookworm libreoffice-writer-nogui), fonts DejaVu Sans
# and OpenSymbol. Uses a local `soffice` when present, otherwise Docker.
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd)"
cd "$dir"

python3 - <<'PY'
import struct
import zlib

width, height = 320, 200
rows = b"".join(
    b"\x00" + b"".join(bytes((x * 255 // (width - 1), y * 255 // (height - 1), 128))
                       for x in range(width))
    for y in range(height)
)

def chunk(kind: bytes, data: bytes) -> bytes:
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
open("src/scan.png", "wb").write(png)
PY

convert="pdf:writer_web_pdf_Export"
infilter=()
if command -v soffice >/dev/null 2>&1; then
  run() { soffice -env:UserInstallation="file://${TMPDIR:-/tmp}/daris-lo-profile" --headless ${infilter[@]+"${infilter[@]}"} --convert-to "$convert" --outdir "$dir" "$@"; }
else
  docker build -t daris-pdf-fixtures:bookworm - <<'DOCKERFILE'
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-dejavu-core fonts-opensymbol poppler-utils \
 && rm -rf /var/lib/apt/lists/*
DOCKERFILE
  run() {
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$dir":/work -w /work \
      daris-pdf-fixtures:bookworm soffice -env:UserInstallation=file:///tmp/lo --headless ${infilter[@]+"${infilter[@]}"} --convert-to "$convert" --outdir /work "$@"
  }
fi

infilter=()
for name in lecture-ru-kk-en partial-pages; do
  run "src/$name.html"
done

# The Writer/Web import drops images, so the image-only page goes through the regular Writer import
# and export (the PDF still has no text layer).
infilter=("--infilter=HTML (StarWriter)")
convert='pdf:writer_pdf_Export'
run "src/scanned-image-only.html"

# garbled-only.pdf is page 4 of partial-pages.pdf (LibreOffice output: private-use glyphs of
# OpenSymbol only). A stand-alone HTML page with only such glyphs renders as an empty page.
# Needs pypdf (the backend virtualenv).
python3 - <<'PY'
from pypdf import PdfReader, PdfWriter

writer = PdfWriter()
writer.add_page(PdfReader("partial-pages.pdf").pages[3])
with open("garbled-only.pdf", "wb") as handle:
    writer.write(handle)
PY
