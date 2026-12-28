#!/bin/sh
# Rebuild whatever is out of date, then the light of the railway scene. SKIP_ASSETS=1 bakes only; GI="scale quality" sets the bake.
cd "$(dirname "$0")/../.."
export PATH="$PWD/.tools/node:$PATH"
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
if [ -z "$SKIP_ASSETS" ]; then
  npm run -s assets || exit 1
fi
node tools/bake-inputs.mjs || exit 1
"$B" -b --factory-startup --python tools/gen/gi.py -- bake ${GI:-.7 .6} 2>&1 | grep --line-buffered -E "^GI|Error|line [0-9]"
# The stretches of the endless line, each with its own light. SEGMENTS="quality [kind ...]" sets what is baked.
"$B" -b --factory-startup --python tools/gen/gi.py -- segments ${SEGMENTS:-.6} 2>&1 | grep --line-buffered -E "^GI|Error|line [0-9]"
