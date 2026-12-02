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


def apply_enrichment(network: Network, data: dict) -> int:
    """Attach offline run tags (scripts/enrich_runs.py) to runs by name.

    Only confident, sourced claims become routing tags; the one-line character
    note is shown to skiers either way. Returns how many runs were tagged.
    """
    runs = data.get("runs", {})
    tagged = 0
    for feature in network.features.values():
        info = runs.get(feature["properties"].get("name") or "")
        if feature["kind"] != "trail" or not info:
            continue
        tags = set()
        if info.get("found") and info.get("confidence") in ("high", "medium"):
            if info.get("groomed") == "usually":
                tags.add("groomers")
            if info.get("moguls") == "usually":
                tags.add("moguls")
            for key, tag in (("trees", "trees"), ("bowl", "bowl"), ("chute", "chute"),
                             ("terrain_park", "park"), ("cat_track", "cat_track")):
                if info.get(key):
                    tags.add(tag)
            if info.get("crowded") == "often":
                tags.add("crowded")
        feature["tags"] = sorted(tags)
        feature["description"] = info.get("character")
        feature["enrichment"] = {k: info.get(k) for k in ("confidence", "sources", "reviewed", "found")}
        tagged += 1
    return tagged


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
    enrichment = manifest_path.parent / meta["enrichment"] if meta.get("enrichment") else None
    if enrichment and enrichment.exists():  # optional: the app works without it
        apply_enrichment(network, json.loads(enrichment.read_text()))
    collections = {kind: {"type": "FeatureCollection", "features": [_slim(f) for f in raw[kind]]}
                   for kind in KINDS}
    areas = []
    if meta.get("areas"):
        areas = json.loads((manifest_path.parent / meta["areas"]).read_text())["areas"]
    run_areas = assign_areas(network, areas) if areas else {}
    public = {k: v for k, v in meta.items() if k not in ("files", "connectors", "routing", "blocked_stitches", "areas", "enrichment")}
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
