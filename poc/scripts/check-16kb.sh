#!/usr/bin/env bash
set -euo pipefail

ROOT="${1:-poc/.runtime/extracted}"
READELF="${READELF:-readelf}"

if [ ! -d "$ROOT" ]; then
  echo "missing runtime directory: $ROOT" >&2
  exit 1
fi

mapfile -t SOS < <(find "$ROOT" -name libnode.so -print)
if [ "${#SOS[@]}" -eq 0 ]; then
  echo "no libnode.so found under $ROOT" >&2
  exit 1
fi

FAIL=0
for SO in "${SOS[@]}"; do
  ABI="$(basename "$(dirname "$SO")")"
  ALIGNS="$("$READELF" -lW "$SO" | awk '$1 == "LOAD" { print $NF }')"
  if [ -z "$ALIGNS" ]; then
    echo "FAIL $ABI: no LOAD segments reported"
    FAIL=1
    continue
  fi
  BAD=""
  while IFS= read -r ALIGN; do
    if (( ALIGN < 16384 )); then
      BAD="$BAD $ALIGN"
    fi
  done <<< "$ALIGNS"
  if [ -n "$BAD" ]; then
    echo "FAIL $ABI: LOAD alignment below 16 KB:$BAD"
    FAIL=1
  else
    echo "PASS $ABI: LOAD alignments: $(printf '%s ' $ALIGNS)"
  fi
done

exit "$FAIL"
