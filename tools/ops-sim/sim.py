"""ArkBins operations simulator: Arkansas demand, real drive times, crew and van needs.

Every order is two jobs: a drop-off on the start day and a pickup at the end of the
rental. Each day the jobs are routed out of Searcy HQ with a greedy insertion that
honours 2-hour arrival windows, an 11-hour shift and van capacity. Prices come from
apps/server/src/order-policy.ts and packages/config/booking-coverage.ts. Everything
else marked ASSUME is an assumption to be tuned with real data.
"""

import json
import math
import random
import sys
from collections import defaultdict

DATA = json.load(open("nodes.json"))
NODES = DATA["nodes"]
HQ = DATA["hq"]
MIN = DATA["minutes"]
MI = DATA["miles"]

# Prices from the repo (cents, by priced weeks), tote and dolly counts per kit.
KITS = {
    "Mini Move": (10, 1, {1: 8000, 2: 12999, 3: 17998, 4: 22997}),
    "Apartment Move": (20, 2, {1: 14899, 2: 19900, 3: 24899, 4: 29898}),
    "Small Home Move": (40, 4, {1: 29899, 2: 34900, 3: 39899, 4: 44898}),
    "Large Home Move": (80, 8, {1: 44899, 2: 49900, 3: 54899, 4: 59898}),
}
LENGTHS = {7: 1, 14: 2, 21: 3, 28: 4, 30: 4}
FREE_MILES, DISTANCE_FEE = 65, 4500

# ASSUME: the most popular kit (Small Home) is the majority; 14 days is the most popular length.
KIT_MIX = {"Small Home Move": 0.5, "Apartment Move": 0.25, "Mini Move": 0.1, "Large Home Move": 0.15}
LENGTH_MIX = {14: 0.6, 7: 0.15, 21: 0.1, 28: 0.05, 30: 0.1}
# ASSUME: 6 AM to 8 PM in 2-hour windows; mornings book the most.
WINDOWS = [(360, 480), (480, 600), (600, 720), (720, 840), (840, 960), (960, 1080), (1080, 1200)]
WINDOW_MIX = [0.08, 0.22, 0.22, 0.16, 0.14, 0.12, 0.06]
WEEKDAY = [0.8, 0.8, 0.85, 0.9, 1.2, 1.6, 0.85]  # Mon..Sun, Friday and Saturday heavier
# ASSUME: stop times, shift, van and cost numbers.
DROP_MIN, DROP_PER_TOTE = 12, 0.2
PICK_MIN, PICK_PER_TOTE = 15, 0.35
SAME_BUILDING_MIN = 5
EARLIEST_DEPART, SHIFT_MIN = 270, 11 * 60  # leave HQ no earlier than 4:30 AM
VAN_TOTES = 160
RELOAD_MIN = 20
DRIVER_PER_HOUR, VAN_PER_MILE = 25.0, 0.70  # loaded wage, about the IRS mileage rate
LOCAL_MPH = 30

AR_IDX = [i for i, n in enumerate(NODES) if n["state"] == "AR"]
AR_W = [NODES[i]["pop"] for i in AR_IDX]
OOS = {n["name"]: i for i, n in enumerate(NODES) if n.get("outOfState")}
BY_NAME = {n["name"]: i for i, n in enumerate(NODES)}


def region(i):
    n = NODES[i]
    if n.get("outOfState"):
        return n["name"]
    m = MIN[HQ][i]
    if m <= 45:
        return "Searcy area (0-45 min)"
    if m <= 90:
        return "Central (45-90 min)"
    if m <= 150:
        return "Mid-state (90-150 min)"
    return "Far corners (150+ min)"


def pick(rng, mix):
    r, acc = rng.random(), 0.0
    for k, w in mix.items():
        acc += w
        if r <= acc:
            return k
    return k


def poisson(rng, lam):
    if lam <= 0:
        return 0
    if lam > 30:
        return max(0, round(rng.gauss(lam, math.sqrt(lam))))
    k, p, L = 0, 1.0, math.exp(-lam)
    while True:
        p *= rng.random()
        if p <= L:
            return k
        k += 1


def place(rng, node):
    radius = 12 if NODES[node].get("rural") else 4  # miles from the node centre
    r, a = radius * math.sqrt(rng.random()), rng.random() * 2 * math.pi
    return (r * math.cos(a), r * math.sin(a))


def leg(a, b):
    """Minutes and miles between two stops (node, offset)."""
    (na, oa), (nb, ob) = a, b
    if na == nb:
        d = math.dist(oa, ob) * 1.3
        return d / LOCAL_MPH * 60, d
    da, db = math.hypot(*oa) * 1.3, math.hypot(*ob) * 1.3
    return MIN[na][nb] + (da + db) / 2 / LOCAL_MPH * 60, MI[na][nb] + (da + db) / 2


HQ_STOP = (HQ, (0.0, 0.0))


def make_order(rng, day, node, kit=None, length=None, window=None, building=None, kind="home"):
    kit = kit or pick(rng, KIT_MIX)
    length = length or pick(rng, LENGTH_MIX)
    window = rng.choices(range(len(WINDOWS)), WINDOW_MIX)[0] if window is None else window
    totes, dollies, prices = KITS[kit]
    price = prices[LENGTHS[length]]
    spot = (0.0, 0.0) if building else place(rng, node)
    fee = DISTANCE_FEE if MI[HQ][node] + math.hypot(*spot) * 1.3 > FREE_MILES else 0
    return {
        "start": day, "end": day + length, "node": node, "spot": spot, "kit": kit,
        "totes": totes, "dollies": dollies, "donation": 1, "length": length,
        "window": window, "pickWindow": rng.choices(range(len(WINDOWS)), WINDOW_MIX)[0],
        "revenue": price + fee, "fee": fee, "building": building, "kind": kind,
    }


def demand(rng, scenario, days):
    orders = []
    per_day = scenario["residentialPerYear"] / 365
    norm = sum(WEEKDAY) / 7
    for day in range(days):
        lam = per_day * WEEKDAY[day % 7] / norm
        for _ in range(poisson(rng, lam)):
            node = rng.choices(AR_IDX, AR_W)[0]
            if MIN[HQ][node] <= scenario.get("maxMinutes", 10**9):
                orders.append(make_order(rng, day, node))
        for name, per_week in scenario.get("outOfStatePerWeek", {}).items():
            for _ in range(poisson(rng, per_week / 7)):
                orders.append(make_order(rng, day, OOS[name], kind="out of state"))
        for b in scenario.get("buildings", []):
            if day < b["from"]:
                continue
            # ASSUME: half the units turn over each year; each move rents one kit.
            for _ in range(poisson(rng, b["units"] * b.get("turnover", 0.5) / 365)):
                orders.append(make_order(rng, day, BY_NAME[b["town"]], kit=b.get("kit", "Apartment Move"),
                                         window=b.get("window", 2), building=b["name"], kind="commercial"))
        for ev in scenario.get("events", []):
            if ev["from"] <= day < ev["from"] + ev["days"]:
                for _ in range(ev["ordersPerDay"]):
                    orders.append(make_order(rng, day, BY_NAME[ev["town"]], kit=ev["kit"], length=ev["length"],
                                             window=rng.choice(ev["windows"]), building=ev["name"], kind="college"))
    return orders


def service_of(j):
    return (DROP_MIN + DROP_PER_TOTE * j["totes"]) if j["type"] == "drop" else (PICK_MIN + PICK_PER_TOTE * j["totes"])


def evaluate(route, hub):
    """Time a route of jobs from the hub and back. Returns (end, start, miles, legs) or None."""
    hq = (hub, (0.0, 0.0))
    if not route:
        return None
    first = route[0]
    m0 = leg(hq, (first["node"], first["spot"]))[0]
    start = max(EARLIEST_DEPART, first["win"][0] - m0)
    t, loc, miles, prev, drop, pick = start, hq, 0.0, None, 0, 0
    legs = []
    for j in route:
        stop = (j["node"], j["spot"])
        extra_min = extra_mi = 0.0
        if drop + (j["totes"] if j["type"] == "drop" else 0) > VAN_TOTES or pick + (j["totes"] if j["type"] == "pick" else 0) > VAN_TOTES:
            r_min, r_mi = leg(loc, hq)
            extra_min, extra_mi, loc, drop, pick = r_min + RELOAD_MIN, r_mi, hq, 0, 0
        same = prev is not None and prev.get("building") and prev.get("building") == j.get("building")
        d_min, d_mi = (0.0, 0.0) if same else leg(loc, stop)
        arrive = max(t + extra_min + d_min, j["win"][0])
        if arrive > j["win"][1]:
            return None
        svc = SAME_BUILDING_MIN + service_of(j) * 0.6 if same else service_of(j)
        legs.append((arrive + svc - t, d_mi + extra_mi))
        t, loc, prev = arrive + svc, stop, j
        miles += d_mi + extra_mi
        if j["type"] == "drop":
            drop += j["totes"]
        else:
            pick += j["totes"]
    b_min, b_mi = leg(loc, hq)
    end = t + b_min
    if end - start > SHIFT_MIN:
        return None
    legs[-1] = (legs[-1][0] + b_min, legs[-1][1] + b_mi)
    return end, start, miles + b_mi, legs


def route_day(jobs, max_vans=None, hub=HQ):
    """Cheapest-insertion routing with 2-hour windows, an 11-hour shift and van capacity."""
    jobs = sorted(jobs, key=lambda j: (-MIN[hub][j["node"]], j["win"][1] - j["win"][0]))
    routes, missed = [], []
    for j in jobs:
        best = None
        for r in routes:
            base = r["eval"]
            base_cost = (base[0] - base[1]) / 60 * DRIVER_PER_HOUR + base[2] * VAN_PER_MILE
            for pos in range(len(r["jobs"]) + 1):
                cand = r["jobs"][:pos] + [j] + r["jobs"][pos:]
                ev = evaluate(cand, hub)
                if ev is None:
                    continue
                cost = (ev[0] - ev[1]) / 60 * DRIVER_PER_HOUR + ev[2] * VAN_PER_MILE - base_cost
                if best is None or cost < best[0]:
                    best = (cost, r, cand, ev)
        if best is None:
            if max_vans is not None and len(routes) >= max_vans:
                missed.append(j)
                continue
            ev = evaluate([j], hub)
            if ev is None:
                j["unreachable"] = True
                missed.append(j)
                continue
            routes.append({"jobs": [j], "eval": ev})
            continue
        _, r, cand, ev = best
        r["jobs"], r["eval"] = cand, ev
    vans = []
    for r in routes:
        end, start, miles, legs = r["eval"]
        for j, (mins, mi) in zip(r["jobs"], legs):
            j["cost"] = mins / 60 * DRIVER_PER_HOUR + mi * VAN_PER_MILE
        vans.append({"depart": start, "end": end, "miles": miles, "jobs": r["jobs"]})
    return vans, missed



def sector(i):
    a, b = NODES[HQ], NODES[i]
    ang = math.degrees(math.atan2(b["lng"] - a["lng"], b["lat"] - a["lat"])) % 360
    return ["NE", "SE", "SW", "NW"][int(ang // 90)]


# Far towns are served on fixed days per direction, like a delivery route calendar.
ZONE_DAYS = {"NE": (0, 3), "SE": (1, 4), "SW": (2, 5), "NW": (1, 4)}


def apply_policy(o, policy, days):
    far = MIN[HQ][o["node"]] > policy.get("farMinutes", 90)
    o["hub"] = HQ
    if policy.get("hubs"):
        o["hub"] = min([HQ] + [BY_NAME[h] for h in policy["hubs"]], key=lambda h: MIN[h][o["node"]])
        far = MIN[o["hub"]][o["node"]] > policy.get("farMinutes", 90)
    o["far"] = far
    if far and policy.get("zoneDays"):
        zd = ZONE_DAYS[sector(o["node"])]
        # Drop on the zone day at or before the start (the extra days are free), pick up at or after the end.
        s = o["start"]
        while s % 7 not in zd:
            s -= 1
        e = o["end"]
        while e % 7 not in zd:
            e += 1
        o["start"], o["end"] = s, e
    if far and policy.get("farWindow"):
        o["dropWin"] = o["pickWin"] = tuple(policy["farWindow"])
    elif policy.get("wideWindows"):
        wide = lambda w: (WINDOWS[w - w % 2][0], WINDOWS[min(w - w % 2 + 1, len(WINDOWS) - 1)][1])
        o["dropWin"], o["pickWin"] = wide(o["window"]), wide(o["pickWindow"])
    else:
        o["dropWin"], o["pickWin"] = WINDOWS[o["window"]], WINDOWS[o["pickWindow"]]


def run(scenario, days=120, warmup=30, seed=7, max_vans=None):
    rng = random.Random(seed)
    orders = demand(rng, scenario, days)
    policy = scenario.get("policy", {})
    jobs_by_day = defaultdict(list)
    for o in orders:
        apply_policy(o, policy, days)
        if 0 <= o["start"]:
            jobs_by_day[o["start"]].append({**o, "type": "drop", "win": o["dropWin"], "order": o})
        if o["end"] < days:
            jobs_by_day[o["end"]].append({**o, "type": "pick", "window": o["pickWindow"], "win": o["pickWin"], "order": o})
    daily = []
    region_cost = defaultdict(lambda: [0, 0.0, 0.0, 0])  # jobs, cost, revenue, orders
    window_jobs = defaultdict(int)
    for day in range(warmup, days):
        jobs = jobs_by_day[day]
        vans, missed = [], []
        for hub in sorted({j["hub"] for j in jobs}):
            v, m = route_day([j for j in jobs if j["hub"] == hub], max_vans, hub)
            vans += v
            missed += m
        hours = sum(v["end"] - v["depart"] for v in vans) / 60
        miles = sum(v["miles"] for v in vans)
        drops = [j for j in jobs if j["type"] == "drop"]
        out_totes = sum(o["totes"] for o in orders if o["start"] <= day < o["end"])
        out_dollies = sum(o["dollies"] for o in orders if o["start"] <= day < o["end"])
        out_bins = sum(1 for o in orders if o["start"] <= day < o["end"])
        for j in jobs:
            window_jobs[j["window"]] += 1
            if "cost" in j:
                r = region_cost[region(j["node"])]
                r[0] += 1
                r[1] += j["cost"]
                if j["type"] == "drop":
                    r[2] += j["revenue"] / 100
                    r[3] += 1
        daily.append({
            "day": day - warmup, "weekday": day % 7, "orders": len(drops), "jobs": len(jobs), "vans": len(vans),
            "missed": len(missed), "unreachable": sum(1 for j in missed if j.get("unreachable")),
            "hours": hours, "miles": miles, "revenue": sum(j["revenue"] for j in drops) / 100,
            "cost": hours * DRIVER_PER_HOUR + miles * VAN_PER_MILE, "totesOut": out_totes,
            "dolliesOut": out_dollies, "binsOut": out_bins,
            "peakWindowJobs": max([sum(1 for j in jobs if j["window"] == w) for w in range(len(WINDOWS))] or [0]),
        })
    return daily, region_cost, window_jobs


def pct(xs, p):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(p * (len(xs) - 1) + 0.5))] if xs else 0


def summarize(name, daily, region_cost):
    n = len(daily)
    s = {
        "scenario": name,
        "ordersPerDay": sum(d["orders"] for d in daily) / n,
        "jobsPerDay": sum(d["jobs"] for d in daily) / n,
        "jobsPeakDay": max(d["jobs"] for d in daily),
        "vansAvg": sum(d["vans"] for d in daily) / n,
        "vansP90": pct([d["vans"] for d in daily], 0.9),
        "vansPeak": max(d["vans"] for d in daily),
        "crewHoursPerDay": sum(d["hours"] for d in daily) / n,
        "milesPerDay": sum(d["miles"] for d in daily) / n,
        "revenuePerDay": sum(d["revenue"] for d in daily) / n,
        "routeCostPerDay": sum(d["cost"] for d in daily) / n,
        "peakTotesOut": max(d["totesOut"] for d in daily),
        "peakDolliesOut": max(d["dolliesOut"] for d in daily),
        "peakBinsOut": max(d["binsOut"] for d in daily),
        "missed": sum(d["missed"] for d in daily),
        "unreachable": sum(d["unreachable"] for d in daily),
        "peakWindowJobs": max(d["peakWindowJobs"] for d in daily),
        "regions": {k: {"jobs": v[0], "costPerJob": v[1] / max(v[0], 1), "orders": v[3],
                        "revenuePerOrder": v[2] / max(v[3], 1)} for k, v in sorted(region_cost.items())},
    }
    s["marginPerDay"] = s["revenuePerDay"] - s["routeCostPerDay"]
    return s


SCENARIOS = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "scenarios.json"))
if __name__ == "__main__":
    out = []
    for sc in SCENARIOS:
        daily, rc, wj = run(sc, max_vans=sc.get("fleet"))
        s = summarize(sc["name"], daily, rc)
        s["daily"] = daily
        s["windowJobs"] = dict(wj)
        out.append(s)
        print(f"{sc['name']:34} orders/d {s['ordersPerDay']:5.1f} jobs/d {s['jobsPerDay']:5.1f} "
              f"vans avg {s['vansAvg']:4.1f} p90 {s['vansP90']:3} peak {s['vansPeak']:3} "
              f"rev/d ${s['revenuePerDay']:8.0f} route$/d ${s['routeCostPerDay']:7.0f} "
              f"totes {s['peakTotesOut']:6} missed {s['missed']} unreachable {s['unreachable']}")
    json.dump(out, open("results.json", "w"))
