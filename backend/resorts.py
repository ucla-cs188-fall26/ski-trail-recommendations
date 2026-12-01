"""Load every resort manifest once and keep its routing graph in memory."""
import json
from dataclasses import dataclass
from pathlib import Path

from routing import build_graph
from routing.graph import BuildConfig, Network

from .recommend import assign_areas

KINDS = ("runs", "lifts", "spots", "ski_area")
DROP = {"skiAreas", "places", "sources"}  # repeated per feature; not needed by the client


@dataclass
class Resort:
    id: str
    meta: dict
    collections: dict  # kind -> slim FeatureCollection served to clients
    network: Network
    areas: list      # [{"id", "name", "lifts"}]
    run_areas: dict  # run id -> {"area", "lift"}


def _slim(feature):
    props = {k: v for k, v in (feature.get("properties") or {}).items() if k not in DROP}
    return {"type": "Feature", "geometry": feature["geometry"], "properties": props}


def load_resort(manifest_path: Path) -> Resort:
    meta = json.loads(manifest_path.read_text())
    raw = {kind: json.loads((manifest_path.parent / meta["files"][kind]).read_text())["features"]
           for kind in KINDS}
    approvals = []
    if meta.get("connectors"):
        approvals = json.loads((manifest_path.parent / meta["connectors"]).read_text())
    # Gap stitching and inferred ratings are configured per resort; see routing/README.md.
    network = build_graph(raw["runs"], raw["lifts"], raw["spots"], config=BuildConfig(**meta.get("routing", {})),
                          approved_connectors=approvals, blocked_stitches=meta.get("blocked_stitches", []))
    collections = {kind: {"type": "FeatureCollection", "features": [_slim(f) for f in raw[kind]]}
                   for kind in KINDS}
    areas = []
    if meta.get("areas"):
        areas = json.loads((manifest_path.parent / meta["areas"]).read_text())["areas"]
    run_areas = assign_areas(network, areas) if areas else {}
    public = {k: v for k, v in meta.items() if k not in ("files", "connectors", "routing", "blocked_stitches", "areas")}
    public["areas"] = [{"id": a["id"], "name": a["name"]} for a in areas]
    return Resort(meta["id"], public, collections, network, areas, run_areas)


def load_all(resorts_dir: Path) -> dict[str, Resort]:
    resorts = {}
    for path in sorted(resorts_dir.glob("*.json")):
        if path.name.endswith((".connectors.json", ".areas.json", ".expected_routes.json")):
            continue
        resort = load_resort(path)
        resorts[resort.id] = resort
    return resorts
