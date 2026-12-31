set -e
cd /home/claude/whammit
python3 tools/import_course.py --geojson ../sawgrass/osm.json --dem ../sawgrass/dem.tif --utm-zone 17 --dem-bbox 461056,3339082,463669,3342165 --canopy ../sawgrass/naip.tif --canopy-auto --canopy-clear 3 --name "TPC Sawgrass (Stadium Course)" --out courses/tpc_sawgrass.json | tail -1
python3 - <<PY
import json
c=json.load(open("courses/tpc_sawgrass.json"));c["holes"][11]["route"]=c["holes"][11]["route"][1:]
json.dump(c,open("courses/tpc_sawgrass.json","w"),separators=(",",":"))
PY
node tools/add_tee_sets.mjs courses/tpc_sawgrass.json tpc_sawgrass | grep -E "card|\["
node tools/clear_play_lines.mjs courses/tpc_sawgrass.json | tail -1
python3 tools/osm_buildings.py courses/tpc_sawgrass.json ../sawgrass/osm.json ../sawgrass/dem.tif 17 461056,3339082,463669,3342165
