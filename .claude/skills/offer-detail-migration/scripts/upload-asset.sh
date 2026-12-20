#!/bin/bash
# Uploads one file to the AEM Author DAM by direct binary upload, with multi-part support for large
# files: initiateUpload -> PUT part(s) -> completeUpload. The DAM folder must exist.
#
# usage: AUTHOR=https://author-pXXXX-eYYYY.adobeaemcloud.com upload-asset.sh <dam folder> <file> <mime>
#   e.g. upload-asset.sh /content/dam/ppl-eds/<locale>/offers/petit /tmp/offers-imgs/.../banner.jpg image/jpeg
# Credentials are added to Author requests automatically; never pass a token.
# Create a folder first with:
#   curl -X POST -H "CSRF-Token: $T" -H 'Content-Type: application/json' \
#     -d '{"class":"assetFolder","properties":{"title":"<name>"}}' "$AUTHOR/api/assets/<path below /content/dam>"
set -u
A=${AUTHOR:?set AUTHOR to the site\'s AEM Author}
folder=$1; file=$2; mime=$3
name=$(basename "$file"); size=$(wc -c < "$file")
if [ "$size" -eq 0 ]; then echo "$name: empty file (download failed?), not uploaded"; exit 1; fi
work=$(mktemp -d /tmp/upl.XXXXXX)
T=$(curl -s -A 'AEM-Coder/1.0' "$A/libs/granite/csrf/token.json" | python3 -I -c "import json,sys;print(json.load(sys.stdin)['token'])")
curl -s -A 'AEM-Coder/1.0' -H "CSRF-Token: $T" --form-string "fileName=$name" --form-string "fileSize=$size" \
  "$A$folder.initiateUpload.json" > "$work/init.json"
# plan the parts: as few as fit the part-size limits, one per upload URI
python3 -I - "$work/init.json" "$size" "$work" <<'EOF' || { echo "$name: initiate failed: $(head -c 200 "$work/init.json")"; rm -rf "$work"; exit 1; }
import json, sys, math
d = json.load(open(sys.argv[1])); size = int(sys.argv[2]); work = sys.argv[3]
f = d['files'][0]; uris = f['uploadURIs']
maxp = int(f.get('maxPartSize', size)); minp = int(f.get('minPartSize', 1))
n = max(1, math.ceil(size / maxp))
if n > len(uris): sys.exit(1)
part = math.ceil(size / n)
if n > 1 and part < minp: part = minp; n = math.ceil(size / part)
with open(f'{work}/plan', 'w') as out:
    for i in range(n):
        out.write(f"{uris[i]}\t{i * part}\t{min(part, size - i * part)}\n")
open(f'{work}/meta', 'w').write(f"{f['uploadToken']}\n{d['completeURI']}\n")
EOF
token=$(sed -n 1p "$work/meta"); complete=$(sed -n 2p "$work/meta")
i=0; codes=""
while IFS=$'\t' read -r uri offset len; do
  tail -c +$((offset + 1)) "$file" | head -c "$len" > "$work/part$i"
  c=$(curl -s -o /dev/null -w "%{http_code}" -X PUT -H "Content-Type: $mime" -H "x-ms-blob-type: BlockBlob" \
    --data-binary "@$work/part$i" "$uri")
  codes="$codes$c "; rm -f "$work/part$i"; i=$((i + 1))
done < "$work/plan"
done_=$(curl -s -A 'AEM-Coder/1.0' -o /dev/null -w "%{http_code}" -H "CSRF-Token: $T" --form-string "fileName=$name" \
  --form-string "mimeType=$mime" --form-string "uploadToken=$token" "$A$complete")
echo "$name: parts=$i put=${codes% } complete=$done_"
rm -rf "$work"
