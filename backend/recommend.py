"""Recommended runs: rank every run the skier is allowed on by how well it fits today."""
import networkx as nx

from routing.geometry import length
from routing.graph import difficulty_group
from routing.preferences import Preferences, assess, run_tags

MIN_LENGTH_M = 120  # shorter pieces are connectors, not runs worth suggesting


def assign_areas(network, areas):
    """run id -> {"area": area id, "lift": serving lift name}.

    A run belongs to the area of the lift you'd ride to reach it: the nearest
    lift top (by route cost) upstream of the run's top. Runs no lift reaches
    fall back to the lift whose bottom station is closest to the run's bottom.
    """
    graph = network.graph
    lift_area = {lift: area["id"] for area in areas for lift in area["lifts"]}
    lifts = [(u, v, d) for u, v, d in graph.edges(data=True) if d["kind"] == "lift"]
    tops = {v: d["name"] for _, v, d in lifts}
    _, paths = nx.multi_source_dijkstra(graph, set(tops), weight="weight")
    nodes_by_run = {}
    for nid, nd in graph.nodes(data=True):
        if nd["role"] == "trail":
            nodes_by_run.setdefault(nd["feature_id"], []).append(nid)
    result = {}
    for fid, nodes in nodes_by_run.items():
        top = min(nodes, key=lambda n: float(n.rsplit("@", 1)[1]))
        lift = tops[paths[top][0]] if top in paths else None
        if lift not in lift_area:
            bottom = graph.nodes[max(nodes, key=lambda n: float(n.rsplit("@", 1)[1]))]["coordinate"]
            named = [(u, d["name"]) for u, _, d in lifts if d["name"] in lift_area]
            lift = min(named, key=lambda item: length([bottom, graph.nodes[item[0]]["coordinate"]]))[1]
        result[fid] = {"area": lift_area[lift], "lift": lift}
    return result


def recommend(network, run_areas, preferences, allowed, area=None, terrain=None, limit=20):
    prefs = preferences if isinstance(preferences, Preferences) else Preferences.from_dict(preferences)
    best = {}
    for fid, feature in network.features.items():
        props, metrics = feature["properties"], feature.get("metrics")
        name = props.get("name")
        if feature["kind"] != "trail" or not name or not metrics or fid not in run_areas:
            continue
        group = difficulty_group(feature)
        if group not in allowed or metrics["length_m"] < MIN_LENGTH_M:
            continue
        if area and run_areas[fid]["area"] != area:
            continue
        tags = run_tags(feature)
        if terrain and terrain not in tags:
            continue
        multiplier, reasons = assess(feature, prefs)
        item = {"id": fid, "name": name, "difficulty": props.get("difficulty"), "difficulty_group": group,
                "inferred": bool(feature.get("inferred")), "area": run_areas[fid]["area"],
                "served_by": run_areas[fid]["lift"], "tags": sorted(tags),
                "description": feature.get("description"),
                "metrics": {k: round(metrics[k], 1) for k in ("length_m", "vertical_m", "avg_grade", "max_grade")},
                "score": round(100 * min(1.0, 0.7 / multiplier)), "reasons": reasons,
                "_rank": (multiplier, -metrics["vertical_m"])}
        # The map splits some runs into several pieces with the same name; keep the best.
        key = (name, item["area"])
        if key not in best or item["_rank"] < best[key]["_rank"]:
            best[key] = item
    ranked = sorted(best.values(), key=lambda item: item["_rank"])[:limit]
    for item in ranked:
        del item["_rank"]
    return ranked
