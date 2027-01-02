#!/bin/sh
# Rebuilds courses/lake_jonesco.json.  Needs, in tools/lake_jonesco/: jonesco_sat.png (Esri World
# Imagery export, 1 m, UTM 17N box 267870,3655280,270470,3657880) and jonesco_dem.tif (3DEP
# exportImage of the same box, 1.5 m).  Run from the repo root with node_modules available.
set -e
D=tools/lake_jonesco; B=267870,3655280,270470,3657880
(cd $D && python3 features.py && python3 canopy_from_photo.py jonesco_sat.png water.npy canopy.tif)
python3 tools/import_course.py --geojson $D/course.geojson --dem $D/jonesco_dem.tif --utm-zone 17 --dem-bbox $B \
  --canopy $D/canopy.tif --canopy-bbox $B --canopy-auto --name "Lake Jonesco" --out courses/lake_jonesco.json
node tools/add_tee_sets.mjs courses/lake_jonesco.json lake_jonesco
node tools/clear_play_lines.mjs courses/lake_jonesco.json
python3 tools/little_fishing_creek/clear_tees.py courses/lake_jonesco.json
python3 tools/course_life.py courses/lake_jonesco.json $D/course.geojson $D/jonesco_sat.png 17 267870 3657880
python3 - <<'PY'
import json
p = "courses/lake_jonesco.json"; d = json.load(open(p))
d["source"] = "Traced from an Esri World Imagery photo and the 18Birdies hole maps; USGS 3DEP (public domain); trees, buildings and tree species from the photo"
json.dump(d, open(p, "w"), separators=(",", ":"))
PY
