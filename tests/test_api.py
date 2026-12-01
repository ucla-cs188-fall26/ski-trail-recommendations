import pytest
from fastapi.testclient import TestClient

from backend.main import app

CHAIR_23_BOTTOM = [-119.037769, 37.6406848]
CHAIR_23_TOP = [-119.039052, 37.6338582]


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as client:
        yield client


def test_resort_and_features(client):
    assert client.get("/v1/resorts/mammoth").json()["counts"]["runs"] == 197
    assert client.get("/v1/resorts/nowhere").status_code == 404
    runs = client.get("/v1/resorts/mammoth/features/runs").json()
    assert "skiAreas" not in runs["features"][0]["properties"]


def test_route_by_coordinate_and_by_feature(client):
    body = {"start": {"coordinate": CHAIR_23_BOTTOM},
            "destination": {"coordinate": CHAIR_23_TOP}, "allow": ["green"]}
    by_coordinate = client.post("/v1/resorts/mammoth/routes", json=body).json()
    assert by_coordinate["status"] == "ok"
    lift = client.get("/v1/resorts/mammoth/search", params={"q": "chair 23"}).json()[0]
    body = {"start": {"feature_id": lift["id"]}, "destination": {"feature_id": lift["id"]}}
    by_feature = client.post("/v1/resorts/mammoth/routes", json=body).json()
    assert by_feature["total_lift_distance_m"] == by_coordinate["total_lift_distance_m"]


def test_bad_requests(client):
    far = {"start": {"coordinate": [-119.0, 37.0]}, "destination": {"coordinate": CHAIR_23_TOP}}
    assert client.post("/v1/resorts/mammoth/routes", json=far).json()["status"] == "snap_failed"
    both = {"start": {"coordinate": [0, 0], "feature_id": "x"}, "destination": {"coordinate": CHAIR_23_TOP}}
    assert client.post("/v1/resorts/mammoth/routes", json=both).status_code == 422


def test_pin_route_snaps_to_nearest_allowed_run_and_returns_steps(client):
    # A pin dropped off-piste near Powder Bowl, routed to Broadway Express.
    body = {"start": {"coordinate": [-119.0365, 37.6440]}, "destination": {"coordinate": [-119.0378, 37.6503]},
            "allow": ["green", "blue"], "snap": "nearest_allowed", "max_snap_m": 150}
    out = client.post("/v1/resorts/mammoth/routes", json=body).json()
    assert out["status"] == "ok", out["message"]
    assert out["start_snap"]["name"] and out["start_snap"]["distance_m"] > 20
    steps = out["steps"]
    assert steps and [s["order"] for s in steps] == list(range(len(steps)))
    assert all(s["kind"] in ("run", "lift", "traverse") for s in steps)
    assert all(s["difficulty_group"] in ("green", "blue") for s in steps if s["kind"] == "run")
    # Strict snapping keeps the original 20 m limit.
    strict = {**body, "snap": "strict", "max_snap_m": 20}
    assert client.post("/v1/resorts/mammoth/routes", json=strict).json()["status"] == "snap_failed"
    assert client.post("/v1/resorts/mammoth/routes", json={**body, "max_snap_m": 500}).status_code == 422


def test_preferences_change_cost_not_feasibility(client):
    body = {"start": {"coordinate": [-119.0365, 37.6440]}, "destination": {"coordinate": [-119.0378, 37.6503]},
            "snap": "nearest_allowed", "max_snap_m": 150}
    mellow = client.post("/v1/resorts/mammoth/routes",
                         json={**body, "preferences": {"challenge": 1, "fall_concern": "high"}}).json()
    plain = client.post("/v1/resorts/mammoth/routes", json=body).json()
    assert mellow["status"] == plain["status"] == "ok"
    assert mellow["total_weighted_cost"] >= plain["total_weighted_cost"]


def test_recommendations_filter_and_explain(client):
    body = {"allow": ["green", "blue"], "preferences": {"challenge": 2, "fall_concern": "high"}, "limit": 50}
    out = client.post("/v1/resorts/mammoth/recommendations", json=body).json()
    assert {a["id"] for a in out["areas"]} >= {"main", "canyon", "eagle"}
    runs = out["runs"]
    assert runs and all(r["difficulty_group"] in ("green", "blue") and r["reasons"] for r in runs)
    assert [r["score"] for r in runs] == sorted((r["score"] for r in runs), reverse=True)
    assert "park" not in runs[0]["tags"]
    canyon = client.post("/v1/resorts/mammoth/recommendations", json={**body, "area": "canyon"}).json()["runs"]
    assert canyon and all(r["area"] == "canyon" for r in canyon)
    assert client.post("/v1/resorts/mammoth/recommendations", json={**body, "area": "mars"}).status_code == 422


def test_feature_end_picks_top_or_bottom(client):
    lift = client.get("/v1/resorts/mammoth/search", params={"q": "chair 23"}).json()[0]
    ride = {"start": {"feature_id": lift["id"], "end": "bottom"}, "destination": {"feature_id": lift["id"], "end": "top"}}
    out = client.post("/v1/resorts/mammoth/routes", json=ride).json()
    assert out["status"] == "ok" and out["total_lift_distance_m"] > 0
    assert [s["kind"] for s in out["steps"]] == ["lift"]
    # Arriving at the bottom of the lift you start at is a zero-length route.
    same = {**ride, "destination": {"feature_id": lift["id"], "end": "bottom"}}
    assert client.post("/v1/resorts/mammoth/routes", json=same).json()["total_lift_distance_m"] == 0


def test_picking_a_run_you_have_not_allowed_says_so(client):
    hit = next(h for h in client.get("/v1/resorts/mammoth/search", params={"q": "top of the world"}).json()
               if h["kind"] == "trail")
    lift = client.get("/v1/resorts/mammoth/search", params={"q": "high five"}).json()[0]
    body = {"start": {"feature_id": hit["id"]}, "destination": {"feature_id": lift["id"], "end": "bottom"},
            "allow": ["green", "blue"], "snap": "nearest_allowed", "max_snap_m": 150}
    out = client.post("/v1/resorts/mammoth/routes", json=body).json()
    assert out["status"] == "not_allowed"
    assert "Top of the World is a black run" in out["message"]


def test_unreachable_route_says_where_it_gets_stuck():
    from routing import build_graph, route
    from test_routing import coord, feature
    n = build_graph([feature("a", [(0, 0, 120), (100, 0, 100)]), feature("b", [(300, 0, 90), (400, 0, 80)])], [])
    out = route(n, coord(10), coord(390))
    assert out["status"] == "unreachable"
    assert out["closest"]["feature_id"] == "a" and out["closest"]["distance_m"] == pytest.approx(290, abs=1)
    assert "Closest reachable: a, 290 m" in out["message"]
