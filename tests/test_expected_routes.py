"""Routes the team knows must exist (data/resorts/*.expected_routes.json).

When someone finds a pair the app can't route, add it to that file. Entries
with "status": "todo" are reported but don't fail the suite.
"""
import json
from pathlib import Path

import pytest

from backend.main import resolve
from backend.resorts import load_resort
from backend.schemas import Endpoint
from routing import route

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = json.loads((ROOT / "data/resorts/mammoth.expected_routes.json").read_text())["routes"]


@pytest.fixture(scope="module")
def resort():
    return load_resort(ROOT / "data/resorts/mammoth.json")


def feature_id(resort, name):
    ids = [fid for fid, f in resort.network.features.items() if f["properties"].get("name") == name]
    assert ids, f"No feature named {name!r}"
    return ids[0]


@pytest.mark.parametrize("case", EXPECTED, ids=lambda c: f"{c['from']['name']} -> {c['to']['name']}")
def test_expected_route_exists(resort, case):
    if case.get("status") == "todo":
        pytest.xfail(case.get("reported_by", "known gap"))
    start = resolve(resort, Endpoint(feature_id=feature_id(resort, case["from"]["name"]), end=case["from"]["end"]), True)
    end = resolve(resort, Endpoint(feature_id=feature_id(resort, case["to"]["name"]), end=case["to"]["end"]), False)
    result = route(resort.network, start, end, case["allow"])
    assert result["status"] == "ok", result["message"]
