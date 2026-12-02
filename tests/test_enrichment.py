"""Offline run tags (scripts/enrich_runs.py output) feed recommendations, carefully."""
from backend.recommend import recommend
from backend.resorts import apply_enrichment
from routing import build_graph
from test_routing import feature


def info(**overrides):
    base = dict(found=True, confidence="high", groomed="unknown", moguls="unknown", trees=False, bowl=False,
                chute=False, terrain_park=False, cat_track=False, crowded="unknown", character="", sources=[])
    return {**base, **overrides}


def network():
    runs = [feature("a", [(0, 0, 200), (400, 0, 120)], difficulty="intermediate", name="Groomer"),
            feature("b", [(0, 50, 200), (400, 50, 120)], difficulty="intermediate", name="Bumps")]
    return build_graph(runs, [])


def test_only_confident_sourced_claims_become_tags():
    n = network()
    count = apply_enrichment(n, {"runs": {
        "Groomer": info(groomed="usually", character="Wide, smooth cruiser."),
        "Bumps": info(moguls="usually", confidence="low", character="Said to be bumpy."),
    }})
    assert count == 2
    assert n.features["a"]["tags"] == ["groomers"] and n.features["a"]["description"] == "Wide, smooth cruiser."
    assert n.features["b"]["tags"] == []  # low confidence: shown as text, not used for ranking
    assert n.features["b"]["description"] == "Said to be bumpy."


def test_tags_change_recommendations():
    n = network()
    apply_enrichment(n, {"runs": {"Groomer": info(groomed="usually"), "Bumps": info(moguls="usually")}})
    areas = {fid: {"area": "main", "lift": "Lift"} for fid in n.features}
    ranked = recommend(n, areas, {"likes": ["groomers"], "avoids": ["moguls"]}, {"blue"})
    assert [r["name"] for r in ranked] == ["Groomer", "Bumps"]
    assert any("Groomers, which you like" in reason for reason in ranked[0]["reasons"])
    assert any("Moguls, which you avoid" in reason for reason in ranked[1]["reasons"])
    assert ranked[0]["score"] > ranked[1]["score"]
