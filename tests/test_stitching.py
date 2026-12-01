"""Gap stitching, uphill-noise tolerance and inferred ratings (all opt-in)."""
import json
from pathlib import Path

import networkx as nx
import pytest

from routing import build_graph, route
from routing.graph import BuildConfig
from routing.metrics import infer_group, run_metrics
from test_routing import coord, feature

STITCH = BuildConfig(stitch_trail_m=30, stitch_lift_m=30, stitch_climb_m=2)
ROOT = Path(__file__).resolve().parents[1]


def kinds(result):
    return [f["properties"]["kind"] for f in result["geojson"]["features"]]


def test_run_ending_short_of_lift_is_stitched_only_when_enabled():
    runs = [feature("approach", [(0, 0, 120), (80, 0, 100)]),
            feature("exit", [(100, 100, 150), (200, 100, 130)])]
    lift = [feature("lift", [(100, 0, 99), (100, 100, 150)], "lift")]
    assert route(build_graph(runs, lift), coord(10), coord(190, 100))["status"] == "unreachable"
    n = build_graph(runs, lift, config=STITCH)
    result = route(n, coord(10), coord(190, 100))
    assert result["status"] == "ok"
    assert "stitch" in kinds(result)
    assert result["total_connector_distance_m"] == pytest.approx(20, abs=0.5)
    # Stitches cost more than skiing the same distance.
    stitch = next(e for *_, e in n.graph.edges(data=True) if e["kind"] == "stitch")
    assert stitch["weight"] == pytest.approx(stitch["length_m"] * STITCH.stitch_cost_factor)
    # Direction of travel only: never from a lift's loading station back onto the run.
    assert route(n, coord(100, 0), coord(10))["status"] != "ok"


def test_stitch_never_climbs_more_than_allowed():
    runs = [feature("a", [(0, 0, 120), (100, 0, 100)]), feature("b", [(120, 0, 105), (220, 0, 90)])]
    assert route(build_graph(runs, [], config=STITCH), coord(10), coord(210))["status"] == "unreachable"
    runs[1]["geometry"]["coordinates"][0][2] = 101.5  # 1.5 m climb: within stitch_climb_m
    assert route(build_graph(runs, [], config=STITCH), coord(10), coord(210))["status"] == "ok"


def test_stitch_respects_difficulty_filter_and_deny_list():
    runs = [feature("hard", [(0, 0, 120), (100, 0, 100)], difficulty="expert"),
            feature("easy", [(110, 0, 99), (200, 0, 90)])]
    n = build_graph(runs, [], config=STITCH)
    assert route(n, coord(10), coord(190))["status"] == "ok"
    assert route(n, coord(150), coord(190), ["green"])["status"] == "ok"
    assert route(n, coord(10), coord(190), ["green"])["status"] == "snap_failed"
    denied = build_graph(runs, [], config=STITCH, blocked_stitches=[{"features": ["easy", "hard"]}])
    assert route(denied, coord(10), coord(190))["status"] == "unreachable"


def test_base_area_stitch_goes_only_downhill_to_a_lift():
    lift = [feature("lift", [(200, 0, 90), (200, 200, 200)], "lift"),
            feature("top", [(200, 200, 200), (300, 200, 180)])]
    above = [feature("run", [(0, 0, 120), (50, 0, 100)])]
    config = BuildConfig(stitch_base_m=200)
    n = build_graph(above, lift[:1], config=config)
    assert any(e["kind"] == "stitch" for *_, e in n.graph.edges(data=True))
    below = [feature("run", [(0, 0, 90), (50, 0, 80)])]  # ends lower than the lift
    n = build_graph(below, lift[:1], config=config)
    assert not any(e["kind"] == "stitch" for *_, e in n.graph.edges(data=True))


def test_uphill_noise_is_kept_only_when_enabled():
    bumpy = [feature("run", [(0, 0, 110), (50, 0, 100), (60, 0, 101), (120, 0, 90)])]
    assert route(build_graph(bumpy, []), coord(10), coord(110))["status"] == "unreachable"
    n = build_graph(bumpy, [], config=BuildConfig(uphill_noise_m=2))
    assert route(n, coord(10), coord(110))["status"] == "ok"
    assert n.report["uphill_noise_segments"][0]["rise_m"] == pytest.approx(1)


def test_unrated_runs_get_an_estimated_rating():
    gentle = feature("cat", [(0, 0, 110), (200, 0, 100)], difficulty=None)  # 5% grade
    n = build_graph([gentle], [], config=BuildConfig(infer_unrated=True))
    assert n.features["cat"]["group"] == "green" and n.features["cat"]["inferred"]
    assert route(n, coord(10), coord(190), ["green"])["status"] == "ok"
    assert route(build_graph([gentle], []), coord(10), coord(190), ["green"])["status"] == "snap_failed"


def test_metrics_and_inference_thresholds():
    m = run_metrics([coord(0, 0, 200), coord(100, 0, 190), coord(150, 0, 150), coord(300, 0, 145)])
    assert m["length_m"] == pytest.approx(300, rel=0.01)
    assert m["vertical_m"] == pytest.approx(55)
    assert m["max_grade"] == pytest.approx(80, rel=0.05)
    assert m["flat_m"] == pytest.approx(150, rel=0.02)
    assert infer_group({"max_grade": 15}) == "green"
    assert infer_group({"max_grade": 35}) == "blue"
    assert infer_group({"max_grade": 60}) == "black"


def test_mammoth_manifest_connects_most_lifts():
    """Regression guard for the demo: the stitched graph must stay well connected."""
    from backend.resorts import load_resort
    network = load_resort(ROOT / "data/resorts/mammoth.json").network
    graph = network.graph
    for a, b, edge in graph.edges(data=True):
        assert edge["coordinates"][0] == graph.nodes[a]["coordinate"]
        if edge["kind"] == "stitch":
            assert graph.nodes[b]["coordinate"][2] - graph.nodes[a]["coordinate"][2] <= 6 + 1e-6
    bottoms = [u for u, _, e in graph.edges(data=True) if e["kind"] == "lift"]
    reach = {u: nx.descendants(graph, u) for u in bottoms}
    pairs = sum(b in reach[a] for a in bottoms for b in bottoms if a != b)
    assert pairs >= 600, pairs  # 1 of 756 before stitching; 627 when written
    json.dumps(network.report["stitches"])


def test_stitches_are_graded_by_steepness_like_runs():
    # Two green runs 60 m apart; the gap between them drops 30 m (50%: black terrain).
    runs = [feature("upper", [(0, 0, 200), (100, 0, 190)]), feature("lower", [(160, 0, 160), (300, 0, 150)])]
    n = build_graph(runs, [], config=BuildConfig(stitch_trail_m=80))
    stitch = next(e for *_, e in n.graph.edges(data=True) if e["kind"] == "stitch")
    assert stitch["difficulty_group"] == "black" and stitch["grade"] == pytest.approx(50, abs=1)
    assert route(n, coord(10), coord(290), ["green"])["status"] == "unreachable"
    assert route(n, coord(10), coord(290), ["green", "black"])["status"] == "ok"
    # The same gap, gentle (10% drop), is a green link.
    runs[1] = feature("lower", [(160, 0, 184), (300, 0, 170)])
    n = build_graph(runs, [], config=BuildConfig(stitch_trail_m=80, stitch_penalty_m=25))
    stitch = next(e for *_, e in n.graph.edges(data=True) if e["kind"] == "stitch")
    assert stitch["difficulty_group"] == "green"
    assert stitch["weight"] == pytest.approx(stitch["length_m"] * 3 + 25)
    assert route(n, coord(10), coord(290), ["green"])["status"] == "ok"
