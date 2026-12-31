# Royal Portrush: keeps the Dunluce Links holes from an Overpass export (the Valley Links shares
# the same hole numbers), turns 13, 16 and 17 to run tee -> green (they are mapped green -> tee),
# and moves the tees of 4, 7 and 14 back to the 2025 Open tees (23, 23 and 62 yds).
# usage: python3 tools/royal_portrush/prep_osm.py overpass.json dunluce_osm.json
# then:  python3 tools/import_course.py --geojson dunluce_osm.json --dem portrush_dem_utm29.tif \
#          --utm-zone 29 --dem-bbox <from merge_dem.py> --name "Royal Portrush (Dunluce Links)" --out courses/royal_portrush.json
#        set links: true and hole 11 par 4, drop the old first point from the routes of 4, 7 and 14,
#        clear extra_trees (a treeless links), then add_tee_sets.mjs ... royal_portrush and clear_play_lines.mjs
import json, math, sys
NAMES = {"Hughie's", "Giant's Grave", "Islay", "Fred Daly's", "White Rocks", "Harry Colt's", "Curran Point", "Dunluce", "Tavern",
         "Himalayas", "PG Stevenson's", "Dhu Varren", "Feathered Bed", "Causeway", "Skerries", "Calamity Corner", "Purgatory", "Babington's"}
d = json.load(open(sys.argv[1], encoding="utf-8-sig"))
d["elements"] = [e for e in d["elements"] if not (e.get("tags", {}).get("golf") == "hole" and e["tags"].get("name") not in NAMES)]
EXT = {"4": 23, "7": 23, "14": 62}
for e in d["elements"]:
    t = e.get("tags", {})
    if t.get("golf") != "hole":
        continue
    if t["ref"] in ("13", "16", "17"):
        e["geometry"] = e["geometry"][::-1]
    if t["ref"] in EXT:
        g = e["geometry"]; a, b = g[0], g[1]; k = math.cos(math.radians(a["lat"]))
        dx, dy = (a["lon"] - b["lon"]) * k, a["lat"] - b["lat"]; s = EXT[t["ref"]] * 0.9144 / 111000 / math.hypot(dx, dy)
        g.insert(0, {"lat": a["lat"] + dy * s, "lon": a["lon"] + dx * s / k})
    e.pop("nodes", None)
json.dump(d, open(sys.argv[2], "w"))
