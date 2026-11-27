#!/usr/bin/env bash
# Downloads the CC0 Poly Haven sources the Blender build uses into tools/src (not shipped; the
# build writes what the panel needs into panel/assets/office). Run once before build_office.py.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p src/textures src/models

texture() { # id resolution
  local json
  json=$(curl -fsSL "https://api.polyhaven.com/files/$1")
  for map in Diffuse nor_gl Rough; do
    local url
    url=$(jq -r --arg m "$map" --arg r "$2" '.[$m][$r].jpg.url // empty' <<<"$json")
    [ -n "$url" ] && curl -fsSL -o "src/textures/$1_$map.jpg" "$url"
  done
}

model() { # id: the 1k glTF and every file it references
  local json dir
  json=$(curl -fsSL "https://api.polyhaven.com/files/$1")
  dir="src/models/$1"
  mkdir -p "$dir"
  curl -fsSL -o "$dir/$1.gltf" "$(jq -r '.gltf["1k"].gltf.url' <<<"$json")"
  jq -r '.gltf["1k"].gltf.include | to_entries[] | "\(.key)\t\(.value.url)"' <<<"$json" |
    while IFS=$'\t' read -r path url; do
      mkdir -p "$dir/$(dirname "$path")"
      curl -fsSL -o "$dir/$path" "$url"
    done
}

for t in white_oak_veneer whitewashed_brick marble_01 rough_linen brushed_concrete brick_wall_001; do
  texture "$t" 2k &
done
model pachira_aquatica_01 &
wait
ls -R src | head -80
