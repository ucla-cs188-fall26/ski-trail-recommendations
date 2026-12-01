import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from routing import route
from routing.graph import difficulty_group

from .recommend import recommend
from .resorts import KINDS, Resort, load_all
from .schemas import Endpoint, RecommendRequest, RouteRequest

ROOT = Path(__file__).resolve().parents[1]
RESORTS_DIR = Path(os.environ.get("ALL_SLOPES_RESORTS_DIR", ROOT / "data/resorts"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.resorts = load_all(RESORTS_DIR)  # ~1.5 s per resort, once
    yield


app = FastAPI(title="all_slopes API", version="0.1.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)


def get_resort(request: Request, resort_id: str) -> Resort:
    resort = request.app.state.resorts.get(resort_id)
    if resort is None:
        raise HTTPException(404, f"Unknown resort: {resort_id}")
    return resort


@app.get("/healthz")
def health(request: Request):
    return {"status": "ok", "resorts": sorted(request.app.state.resorts)}


@app.get("/v1/resorts")
def list_resorts(request: Request):
    return [r.meta for r in request.app.state.resorts.values()]


@app.get("/v1/resorts/{resort_id}")
def resort_detail(request: Request, resort_id: str):
    resort = get_resort(request, resort_id)
    report = resort.network.report
    return {**resort.meta, "counts": {k: len(v["features"]) for k, v in resort.collections.items()},
            "graph": {k: report[k] for k in ("nodes", "edges", "weak_components")}}


@app.get("/v1/resorts/{resort_id}/features/{kind}")
def features(request: Request, resort_id: str, kind: str):
    if kind not in KINDS:
        raise HTTPException(404, f"Unknown feature kind: {kind}")
    return get_resort(request, resort_id).collections[kind]


@app.get("/v1/resorts/{resort_id}/search")
def search(request: Request, resort_id: str, q: str, limit: int = 10):
    resort = get_resort(request, resort_id)
    needle = q.strip().lower()
    hits = []
    for fid, f in resort.network.features.items():
        name = f["properties"].get("name") or ""
        if needle and needle in name.lower():
            hits.append({"id": fid, "name": name, "kind": f["kind"],
                         "difficulty": f["properties"].get("difficulty")})
    hits.sort(key=lambda h: (not h["name"].lower().startswith(needle), h["name"]))
    return hits[:limit]


def resolve(resort: Resort, endpoint: Endpoint, is_start: bool):
    """Turn a feature reference into a coordinate on the routing graph."""
    if endpoint.coordinate is not None:
        return list(endpoint.coordinate)
    if endpoint.feature_id not in resort.network.features:
        raise HTTPException(422, f"Unknown feature: {endpoint.feature_id}")
    graph = resort.network.graph
    nodes = [(n, d) for n, d in graph.nodes(data=True) if d["feature_id"] == endpoint.feature_id]
    if not nodes:
        raise HTTPException(422, f"Feature {endpoint.feature_id} is not on the routing graph")
    top = endpoint.end == "top" if endpoint.end else None
    if nodes[0][1]["role"] != "trail":  # lift: board at the bottom, arrive at the top
        top = (not is_start) if top is None else top
        role = "unloading" if top else "loading"
        return next(d["coordinate"] for _, d in nodes if d["role"] == role)
    # Trail node IDs are "<feature>@<position>" with position 0 at the top.
    top = is_start if top is None else top
    ordered = sorted(nodes, key=lambda item: float(item[0].rsplit("@", 1)[1]))
    return (ordered[0] if top else ordered[-1])[1]["coordinate"]


@app.post("/v1/resorts/{resort_id}/routes")
def create_route(request: Request, resort_id: str, body: RouteRequest):
    resort = get_resort(request, resort_id)
    for label, endpoint in (("Start", body.start), ("Destination", body.destination)):
        # A run picked by name must be one the skier allows; never swap in a different run.
        feature = resort.network.features.get(endpoint.feature_id) if endpoint.feature_id else None
        group = difficulty_group(feature) if feature and feature["kind"] == "trail" else None
        if group and group not in body.allow and not (group == "unknown" and body.include_unknown):
            name = feature["properties"].get("name") or "That run"
            rating = {"unknown": "an unrated"}.get(group, f"a {group}")
            return {"status": "not_allowed", "message": f"{label}: {name} is {rating} run, which you haven't allowed.",
                    "total_trail_distance_m": 0, "total_lift_distance_m": 0, "total_connector_distance_m": 0,
                    "lifts_used": [], "steps": [], "geojson": {"type": "FeatureCollection", "features": []}}
    try:
        result = route(resort.network,
                       resolve(resort, body.start, True), resolve(resort, body.destination, False),
                       body.allow, body.include_unknown, body.max_snap_m,
                       preferences=body.preferences.model_dump() if body.preferences else None,
                       snap_mode=body.snap)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    result.pop("path")  # same data as geojson feature properties
    return result


@app.post("/v1/resorts/{resort_id}/recommendations")
def recommendations(request: Request, resort_id: str, body: RecommendRequest):
    resort = get_resort(request, resort_id)
    if body.area and body.area not in {a["id"] for a in resort.areas}:
        raise HTTPException(422, f"Unknown area: {body.area}")
    runs = recommend(resort.network, resort.run_areas, body.preferences.model_dump(), set(body.allow),
                     area=body.area, terrain=body.terrain, limit=body.limit)
    return {"areas": resort.meta["areas"], "runs": runs}


@app.get("/v1/resorts/{resort_id}/audit")
def audit(request: Request, resort_id: str):
    return get_resort(request, resort_id).network.report


# Last: the existing viewer, same origin as the API (no CORS needed).
app.mount("/", StaticFiles(directory=ROOT / "maplibre", html=True), name="viewer")
