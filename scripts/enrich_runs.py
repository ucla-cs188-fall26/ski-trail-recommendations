#!/usr/bin/env python3
"""Offline run enrichment: ask Claude (with web search) what each Mammoth run is like.

The map data has a rating and a 3D line for every run, but almost nothing about
grooming, moguls, trees or character. This script looks each named run up on
the web, once, and writes structured tags to data/enriched/mammoth_runs.json.
The backend only reads that file, so the app never calls the model at request
time ("offline mode"); the demo works with no API key and no network.

    .venv/bin/python -m pip install -e ".[enrich]"
    echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env        # gitignored
    .venv/bin/python scripts/enrich_runs.py --limit 8   # try a small batch first
    .venv/bin/python scripts/enrich_runs.py             # the rest (resumes; skips done runs)

Every tag is a claim from public web pages, not ground truth: the output marks
each run's confidence and sources, and `reviewed: false` until a teammate
checks it. Safety-relevant tags (chute, moguls on a blue) deserve a look first.
"""
import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

# Sonnet reads search results and fills the form well at about 60% of Opus's cost.
# Searches cost the same on any model ($10 per 1,000).
MODEL = "claude-sonnet-5-5"
PRICES = {"claude-sonnet-5-5": (2e-6, 10e-6), "claude-opus-5-5": (4e-6, 20e-6), "claude-haiku-5-5": (0.1e-6, 0.5e-6)}
OUT = ROOT / "data/enriched/mammoth_runs.json"
FREQ = ["usually", "sometimes", "rarely", "unknown"]

RUN_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "found": {"type": "boolean", "description": "Whether any source actually describes this run"},
        "groomed": {"type": "string", "enum": FREQ},
        "moguls": {"type": "string", "enum": FREQ},
        "trees": {"type": "boolean", "description": "Gladed or tree skiing"},
        "bowl": {"type": "boolean", "description": "Open bowl or face"},
        "chute": {"type": "boolean", "description": "Narrow chute, couloir or rocky gully"},
        "terrain_park": {"type": "boolean"},
        "cat_track": {"type": "boolean", "description": "Mostly a flat road or connector"},
        "crowded": {"type": "string", "enum": ["often", "sometimes", "rarely", "unknown"]},
        "character": {"type": "string", "description": "One plain sentence a visiting intermediate would find useful"},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
        "sources": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["name", "found", "groomed", "moguls", "trees", "bowl", "chute", "terrain_park",
                 "cat_track", "crowded", "character", "confidence", "sources"],
    "additionalProperties": False,
}
SCHEMA = {
    "type": "object",
    "properties": {"runs": {"type": "array", "items": RUN_SCHEMA}},
    "required": ["runs"],
    "additionalProperties": False,
}

SYSTEM = """You research ski runs at Mammoth Mountain, California, for a trail-recommendation app used by \
beginner and intermediate skiers visiting an unfamiliar mountain.

For each run you are given, search the web (resort pages, trail guides, ski forums, reviews) and report what \
the sources say about it: grooming, moguls, trees, open bowl, chute, terrain park, cat track, crowds, and one \
sentence of character a visiting intermediate would find useful.

Rules:
- Search for every run before answering: at least one search per run, e.g. "<run name> Mammoth Mountain". Try a second query (trail guide, forum, review) when the first finds nothing. Never mark a run found=false without having searched for it.
- Only report what sources support. If nothing describes the run, set found=false, confidence=low, use \
"unknown" for frequencies and false for the booleans, and write a character sentence based only on the map \
facts you were given (say it is from the trail map).
- The map facts (rating, length, vertical drop, steepest pitch) are measured; prefer them over vague sources \
for steepness.
- Grooming changes daily. "usually" means sources describe it as a regularly groomed run.
- List the URLs you relied on in sources.
- Return every run you were given, with the name spelled exactly as given."""


def load_key():
    """Read ANTHROPIC_API_KEY from the environment or the repo's gitignored .env file."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        return
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip() == "ANTHROPIC_API_KEY" and value.strip():
                os.environ["ANTHROPIC_API_KEY"] = value.strip().strip('"').strip("'")


def run_facts():
    """Named runs with their measured map facts, one entry per name."""
    from backend.resorts import load_resort
    from routing.graph import difficulty_group
    resort = load_resort(ROOT / "data/resorts/mammoth.json")
    areas = {a["id"]: a["name"] for a in resort.areas}
    facts = {}
    for fid, feature in resort.network.features.items():
        name = feature["properties"].get("name")
        metrics = feature.get("metrics")
        if feature["kind"] != "trail" or not name or not metrics:
            continue
        if name in facts and facts[name]["length_m"] >= metrics["length_m"]:
            continue  # some runs are split into pieces; describe the longest
        place = resort.run_areas.get(fid, {})
        facts[name] = {"name": name, "rating": difficulty_group(feature),
                       "official_difficulty": feature["properties"].get("difficulty"),
                       "length_m": round(metrics["length_m"]), "vertical_m": round(metrics["vertical_m"]),
                       "steepest_pitch_pct": round(metrics["max_grade"]),
                       "area": areas.get(place.get("area"), "unknown"), "served_by_lift": place.get("lift")}
    return facts


def ask(client, batch, model, effort):
    """One request for a batch of runs; returns the parsed list and the usage."""
    messages = [{"role": "user", "content": "Research these Mammoth Mountain runs:\n"
                 + json.dumps(batch, indent=1)}]
    for _ in range(4):  # resume server-tool turns that pause
        response = client.beta.messages.create(
            model=model,
            max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=SYSTEM,
            output_config={"effort": effort, "format": {"type": "json_schema", "schema": SCHEMA}},
            tools=[{"type": "web_search_20260209", "name": "web_search", "max_uses": 3 * len(batch)}],
            messages=messages,
        )
        if response.stop_reason == "pause_turn":
            messages = messages + [{"role": "assistant", "content": response.content}]
            continue
        break
    if response.stop_reason == "refusal":
        raise RuntimeError(f"Refused: {response.stop_details}")
    if response.stop_reason == "max_tokens":
        raise RuntimeError("Hit max_tokens; use a smaller --batch-size")
    text = [b.text for b in response.content if b.type == "text"]
    if not text:
        raise RuntimeError(f"No text in response (stop_reason {response.stop_reason})")
    try:
        return json.loads(text[-1])["runs"], response.usage
    except (json.JSONDecodeError, KeyError) as error:
        raise RuntimeError(f"Unparseable output: {error}") from error


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--limit", type=int, help="Enrich at most this many runs this time")
    parser.add_argument("--names", nargs="+", help="Only these run names (re-does them)")
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--dry-run", action="store_true", help="Print the batches; no API calls")
    parser.add_argument("--model", default=MODEL, choices=sorted(PRICES))
    parser.add_argument("--effort", default="high", choices=["low", "medium", "high", "xhigh", "max"])
    parser.add_argument("--redo-not-found", action="store_true", help="Re-run runs saved with found=false")
    args = parser.parse_args()

    facts = run_facts()
    existing = json.loads(OUT.read_text()) if OUT.exists() else {"runs": {}}
    if args.names:
        todo = [facts[n] for n in args.names if n in facts]
    elif args.redo_not_found:
        todo = [facts[n] for n, r in sorted(existing["runs"].items()) if not r.get("found") and n in facts]
    else:
        todo = [f for n, f in sorted(facts.items()) if n not in existing["runs"]]
    if args.limit:
        todo = todo[:args.limit]
    batches = [todo[i:i + args.batch_size] for i in range(0, len(todo), args.batch_size)]
    print(f"{len(facts)} named runs, {len(existing['runs'])} already enriched, {len(todo)} to do in {len(batches)} requests")
    if args.dry_run or not todo:
        for batch in batches:
            print("  ", [f["name"] for f in batch])
        return

    load_key()
    import anthropic
    if not os.environ.get("ANTHROPIC_API_KEY"):
        sys.exit("Set ANTHROPIC_API_KEY (or put it in .env at the repo root, which git ignores).")
    client = anthropic.Anthropic()
    totals = {"input": 0, "output": 0, "searches": 0}
    for number, batch in enumerate(batches, 1):
        names = {f["name"] for f in batch}
        started = time.time()
        try:
            runs, usage = ask(client, batch, args.model, args.effort)
        except (RuntimeError, anthropic.APIStatusError, anthropic.APIConnectionError) as error:
            print(f"  batch {number}: failed ({error}); skipping, rerun to retry")
            continue
        totals["input"] += usage.input_tokens
        totals["output"] += usage.output_tokens
        server = getattr(usage, "server_tool_use", None)
        totals["searches"] += getattr(server, "web_search_requests", 0) or 0
        for run in runs:
            if run["name"] in names:
                existing["runs"][run["name"]] = {**run, "reviewed": False, "model": args.model}
        missing = names - {r["name"] for r in runs}
        existing.update(generated_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
                        note="Generated by scripts/enrich_runs.py from web sources. Not ground truth: "
                             "check runs and set reviewed=true.")
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(existing, indent=1, sort_keys=True) + "\n")
        print(f"  batch {number}/{len(batches)}: {len(runs)} runs in {time.time() - started:.0f}s"
              + (f"; missing {sorted(missing)}" if missing else ""))
    price_in, price_out = PRICES[args.model]
    cost = totals["input"] * price_in + totals["output"] * price_out + totals["searches"] * 0.01
    print(f"Tokens in {totals['input']:,}, out {totals['output']:,}, searches {totals['searches']}: about ${cost:.2f}")
    print(f"Wrote {OUT.relative_to(ROOT)} ({len(existing['runs'])} runs)")


if __name__ == "__main__":
    main()
