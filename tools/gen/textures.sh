#!/bin/sh
# Bake textures four at a time. No arguments = all.
cd "$(dirname "$0")"
PY="${BLENDER_PY:-/c/Program Files/Blender Foundation/Blender 5.3/5.3/python/bin/python.exe}"
[ $# -eq 0 ] && set -- concrete slab brick rust steel paint wood asphalt ground ballast stone felt jersey ribknit meshknit skin coinface signface
export OPENBLAS_NUM_THREADS=2
printf '%s\n' "$@" | xargs -P 4 -I{} "$PY" textures.py {}
