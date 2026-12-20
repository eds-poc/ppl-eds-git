#!/bin/bash
# Creates offer pages on AEM Author from the import JSON written by xml2json-offers.py. Never
# replaces a page: one that already exists is reported and left as it is (use
# update-embed-code.py to change an existing page's code).
#
# usage: AUTHOR=https://author-pXXXX-eYYYY.adobeaemcloud.com create-pages.sh <json dir> <locale> [site]
#   pages go below <site>/<locale>/offers (site defaults to /content/ppl-eds-git). A "~" in a file name is a
#   sub-folder ("2x-rewards-hsbc~elevate-your-winter-travel.json"): the parent page
#   (offers, 2x-rewards-hsbc) is created first as an empty page if it doesn't exist.
# Credentials are added to Author requests automatically; never pass a token.
set -u
A=${AUTHOR:?set AUTHOR to the site\'s AEM Author}
dir=${1:?json dir}; locale=${2:?locale, e.g. en-uk}; B=${3:-/content/ppl-eds-git}/$locale/offers
work=$(mktemp -d /tmp/pages.XXXXXX)
T=$(curl -s -A 'AEM-Coder/1.0' "$A/libs/granite/csrf/token.json" | python3 -I -c "import json,sys;print(json.load(sys.stdin)['token'])")

exists() { [ "$(curl -s -A 'AEM-Coder/1.0' -o /dev/null -w '%{http_code}' "$A$1/jcr:content.json")" = 200 ]; }
import_page() { # <parent> <name> <json file>
  local c msg
  c=$(curl -s -A 'AEM-Coder/1.0' -o "$work/resp.html" -w "%{http_code}" -H "CSRF-Token: $T" \
    -F ":operation=import" -F ":contentType=json" --form-string ":name=$2" -F ":replace=false" \
    -F ":content=<$3" "$A$1")
  msg=$(grep -o '<div id="Message">[^<]*' "$work/resp.html" | sed 's/<div id="Message">//' | head -1)
  echo "$c $1/$2 $msg"
}
ensure_parent() { # <page path>: creates it as an empty page titled after its name
  local path=$1
  exists "$path" && return
  ensure_parent "$(dirname "$path")"
  local title; title=$(basename "$path" | tr '-' ' ')
  printf '{"jcr:primaryType":"cq:Page","jcr:content":{"jcr:primaryType":"cq:PageContent","jcr:title":"%s","cq:template":"/libs/core/franklin/templates/page","sling:resourceType":"core/franklin/components/page/v1/page"}}' \
    "$title" > "$work/parent.json"
  import_page "$(dirname "$path")" "$(basename "$path")" "$work/parent.json"
}

for j in "$dir"/*.json; do
  rel=$(basename "$j" .json | tr '~' '/')
  parent=$(dirname "$B/$rel"); name=$(basename "$rel")
  case "$name" in *_*) echo "SKIP $B/$rel: page names can't have underscores (Edge Delivery)"; continue;; esac
  if exists "$B/$rel"; then echo "EXISTS $B/$rel (not replaced)"; continue; fi
  ensure_parent "$parent"
  import_page "$parent" "$name" "$j"
done
rm -rf "$work"
