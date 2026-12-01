#!/usr/bin/env python3
"""List the places routes get stuck, worst first, so the team can fix them.

    .venv/bin/python scripts/gaps.py [--allow green blue] [--manifest data/resorts/mammoth.json]

Prints:
  1. lifts whose top can't reach any other lift, and lifts nothing reaches;
  2. dead ends: run pieces that lead nowhere, with the nearest other run or lift
     (distance and how much higher it is). A short gap with a small climb is a
     candidate for the blocked/approved lists in the manifest, or for raising
     a stitch distance; a long one needs a hand-drawn connector.

Then add the pair you checked to data/resorts/<id>.expected_routes.json.
"""
import argparse
import sys
from pathlib import Path

import networkx as nx
from shapely.geometry import Point

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.resorts import load_resort  # noqa: E402
from routing.geometry import xy  # noqa: E402
from routing.router import filtered_graph, permitted_features  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--manifest", type=Path, default=ROOT / "data/resorts/mammoth.json")
    parser.add_argument("--allow", nargs="+", default=["green", "blue", "black"], choices=["green", "blue", "black"])
    parser.add_argument("--limit", type=int, default=25)
    args = parser.parse_args()

    network = load_resort(args.manifest).network
    allowed = set(args.allow)
    graph = filtered_graph(network, allowed, permitted_features(network, allowed, False))
    name = lambda n: network.features[graph.nodes[n]["feature_id"]]["properties"].get("name") or "(unnamed)"

    lifts = [(u, v) for u, v, d in graph.edges(data=True) if d["kind"] == "lift"]
    reach = {u: nx.descendants(graph, u) for u, _ in lifts}
    print(f"Allowed: {', '.join(args.allow)}")
    ok = sum(b in reach[a] for a, _ in lifts for b, _ in lifts if a != b)
    print(f"Lift-to-lift trips routable: {ok}/{len(lifts) * (len(lifts) - 1)}\n")
    print("Lifts cut off from the rest of the mountain:")
    for u, _ in lifts:
        out = sum(b in reach[u] for b, _ in lifts if b != u)
        into = sum(u in reach[b] for b, _ in lifts if b != u)
        if out <= 2 or into <= 2:
            print(f"  {name(u):<26} reaches {out:2d} lifts, reached from {into:2d}")

    # Dead ends: trail nodes with no way out, nearest other feature in the full graph.
    lines = [(e["feature_id"], [xy(c) for c in e["coordinates"]], e["coordinates"])
             for _, _, e in network.graph.edges(data=True) if e["kind"] in ("trail", "lift")]
    from shapely.geometry import LineString
    from shapely.strtree import STRtree
    shapes = [LineString(p) for _, p, _ in lines]
    tree = STRtree(shapes)
    dead = []
    for n, d in graph.nodes(data=True):
        if d["role"] != "trail" or graph.out_degree(n):
            continue
        point = Point(xy(d["coordinate"]))
        best = None
        for i in tree.query(point.buffer(400)):
            fid = lines[int(i)][0]
            if fid == d["feature_id"]:
                continue
            dist = point.distance(shapes[int(i)])
            if best is None or dist < best[0]:
                z = max(c[2] for c in lines[int(i)][2]) if network.features[fid]["kind"] == "trail" else lines[int(i)][2][0][2]
                best = (dist, fid, min(z, max(c[2] for c in lines[int(i)][2])) - d["coordinate"][2])
        # Weight by how much of the mountain drains into this dead end.
        upstream = len(nx.ancestors(graph, n))
        dead.append((upstream, n, best))
    dead.sort(key=lambda item: -item[0])
    print(f"\nDead ends ({len(dead)}), most traffic first:")
    for upstream, n, best in dead[:args.limit]:
        c = graph.nodes[n]["coordinate"]
        near = (f"nearest: {network.features[best[1]]['properties'].get('name') or '(unnamed)'} "
                f"{best[0]:.0f} m away" if best else "nothing within 400 m")
        print(f"  {name(n):<24} at [{c[0]:.5f}, {c[1]:.5f}] z={c[2]:.0f}  ({upstream} upstream nodes)  {near}")


if __name__ == "__main__":
    main()
