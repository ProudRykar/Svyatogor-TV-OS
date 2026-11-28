#!/bin/bash
# Read-only HTTP probe. Directed only at 192.168.88.249.
# Saves headers and bodies into separate files.
set -u
HOST=192.168.88.249
BASE=/home/proudrykar/Develop/TV_proshivka/diagnostics
PATHS=( "/" "/description.xml" "/rootDesc.xml" "/dmr.xml" "/upnp/description.xml" \
        "/smp_2_" "/smp_4_" "/smp_6_" "/smp_10_" "/smp_18_" \
        "/nservice/" "/config" "/config.xml" "/api/" "/ws/" )
INDEX="$BASE/http/index.tsv"
printf 'port\tscheme\tmethod\tpath\thttp_code\tcontent_type\tsize\tcurl_error\n' > "$INDEX"

probe() {
  local port="$1" scheme="$2" method="$3" path="$4"
  local dir="$BASE/${scheme}/port_${port}"
  mkdir -p "$dir"
  local tag
  tag=$(printf '%s_%s' "$method" "$path" | tr -c 'A-Za-z0-9_-' '_')
  local hdr="$dir/${tag}.headers" body="$dir/${tag}.body"
  local extra=()
  [ "$method" = "HEAD" ] && extra=(-I)
  [ "$method" = "OPTIONS" ] && extra=(-X OPTIONS)
  local out
  out=$(curl -sS -m 6 "${extra[@]}" -D "$hdr" -o "$body" \
        -w '%{http_code}\t%{content_type}\t%{size_download}' \
        "${scheme}://${HOST}:${port}${path}" 2>&1)
  local code="ERR" ct="-" size="0" err=""
  if [[ "$out" == *$'\t'* ]]; then
    IFS=$'\t' read -r code ct size <<< "$out"
  else
    err="$out"
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$port" "$scheme" "$method" "$path" "$code" "$ct" "$size" "$err" >> "$INDEX"
  echo "[$port/$scheme $method $path] code=$code ct=$ct size=$size err=$err"
}

for port in 80 9090 7676; do
  for m in GET HEAD OPTIONS; do probe "$port" http "$m" "/"; done
  for p in "${PATHS[@]}"; do
    [ "$p" = "/" ] && continue
    probe "$port" http GET "$p"
  done
done

# 443: try plain HTTP too (TLS failed earlier)
for m in GET HEAD OPTIONS; do probe 443 http "$m" "/"; done
for p in "${PATHS[@]}"; do
  [ "$p" = "/" ] && continue
  probe 443 http GET "$p"
done
echo "DONE; index: $INDEX"
