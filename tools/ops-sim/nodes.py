"""Build demand nodes from Census files and a drive-time matrix from public OSRM.

Inputs (Census, public): pop_05.csv (city + county population estimates 2023),
gaz_ar.txt / gaz_tn.txt / gaz_tx.txt (place centroids), gaz_cty_05.txt (county centroids).
Output: nodes.json with every node and an OSRM duration/distance matrix.
"""

import csv
import json
import time
import urllib.request

HQ = "Searcy city"
OUT_OF_STATE = {
    ("TN", "Memphis city"): "Memphis TN",
    ("TX", "Texarkana city"): "Texarkana TX",
    ("TX", "Dallas city"): "Dallas TX",
}


def gaz(path):
    rows = {}
    with open(path, encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f, delimiter="\t")
        header = [h.strip() for h in next(reader)]
        for r in reader:
            r = [c.strip() for c in r]
            d = dict(zip(header, r))
            rows[d["NAME"]] = (float(d["INTPTLAT"]), float(d["INTPTLONG"]), d.get("GEOID", ""))
    return rows


places = gaz("gaz_ar.txt")
counties = gaz("gaz_cty_05.txt")

pop_place = {}
county_name = {}
parts = []
with open("pop_05.csv", encoding="latin-1") as f:
    for d in csv.DictReader(f):
        pop = int(d["POPESTIMATE2023"])
        if d["SUMLEV"] == "162":
            pop_place[d["NAME"]] = pop
        elif d["SUMLEV"] == "050":
            county_name[d["COUNTY"]] = d["NAME"]
        elif d["SUMLEV"] == "157":
            parts.append((d["COUNTY"], d["NAME"].removesuffix(" (pt.)"), pop))

nodes = []
county_pop = {}
town_pop = {}
rolled = 0
# Towns of 5,000+ people are their own node; smaller towns and rural areas roll up to their county.
for code, name, pop in parts:
    if not name.startswith("Balance of") and pop_place.get(name, 0) >= 5000 and name in places:
        town_pop[name] = town_pop.get(name, 0) + pop
    else:
        cname = county_name[code]
        county_pop[cname] = county_pop.get(cname, 0) + pop
        rolled += pop
for name, pop in town_pop.items():
    lat, lng, _ = places[name]
    nodes.append({"name": name.replace(" city", ""), "state": "AR", "pop": pop, "lat": lat, "lng": lng})
for name, pop in county_pop.items():
    lat, lng, _ = counties[name]
    nodes.append({"name": name, "state": "AR", "pop": pop, "lat": lat, "lng": lng, "rural": True})

small_towns = rolled
for (st, name), label in OUT_OF_STATE.items():
    g = gaz(f"gaz_{st.lower()}.txt")
    lat, lng, _ = g[name]
    nodes.append({"name": label, "state": st, "pop": 0, "lat": lat, "lng": lng, "outOfState": True})

hq_index = next(i for i, n in enumerate(nodes) if n["name"] == "Searcy")
n = len(nodes)
dur = [[0.0] * n for _ in range(n)]
dist = [[0.0] * n for _ in range(n)]
CHUNK = 45
for a in range(0, n, CHUNK):
    for b in range(0, n, CHUNK):
        src = list(range(a, min(a + CHUNK, n)))
        dst = list(range(b, min(b + CHUNK, n)))
        idx = src + [j for j in dst if j not in src]
        coords = ";".join(f"{nodes[i]['lng']:.5f},{nodes[i]['lat']:.5f}" for i in idx)
        pos = {i: k for k, i in enumerate(idx)}
        url = (
            f"https://router.project-osrm.org/table/v1/driving/{coords}"
            f"?sources={';'.join(str(pos[i]) for i in src)}"
            f"&destinations={';'.join(str(pos[j]) for j in dst)}&annotations=duration,distance"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "route-sim/1.0"})
        for attempt in range(5):
            try:
                data = json.load(urllib.request.urlopen(req, timeout=60))
                break
            except Exception as e:  # noqa: BLE001
                print("retry", attempt, e)
                time.sleep(3 + attempt * 3)
        for si, i in enumerate(src):
            for di, j in enumerate(dst):
                dur[i][j] = (data["durations"][si][di] or 0) / 60
                dist[i][j] = (data["distances"][si][di] or 0) / 1609.344
        time.sleep(1.2)

r1 = lambda m: [[round(x, 1) for x in row] for row in m]
json.dump({"nodes": nodes, "hq": hq_index, "minutes": r1(dur), "miles": r1(dist), "smallTownPop": small_towns},
          open("nodes.json", "w"), separators=(",", ":"))
print(n, "nodes; rolled small-town pop", small_towns, "hq", hq_index)
for name in ["Little Rock", "Conway", "Clinton", "Jonesboro", "Blytheville", "Bentonville", "Fayetteville", "Fort Smith", "Texarkana", "El Dorado", "Lake Village", "Memphis TN", "Dallas TX", "Texarkana TX"]:
    i = next((k for k, x in enumerate(nodes) if x["name"] == name), None)
    if i is not None:
        print(f"{name:14} {dur[hq_index][i]:6.0f} min {dist[hq_index][i]:6.0f} mi")
