"""Turn a skier's profile and today's mood into run costs and run scores.

Ability stays a hard filter (allowed difficulties, applied in the router).
Everything here is soft: a multiplier on a run's length in the route search,
and the same multiplier ranks runs for recommendations. 1.0 is neutral,
below 1 is preferred, above 1 is avoided. Each multiplier comes with
plain-language reasons so the app can say why a run was picked.
"""
from dataclasses import dataclass, field

from .graph import difficulty_group

ENJOY = {"love": 0.75, "like": 1.0, "meh": 1.5}
# Steepest grade (%) a skier is happy with at each challenge level (1 = mellow).
# Mammoth's median max grade: green ~18%, blue ~31%, black ~52%.
TARGET_GRADE = {1: 20, 2: 27, 3: 35, 4: 48, 5: 65}
FALL_WEIGHT = {"low": 0.5, "medium": 1.0, "high": 2.0}
FLATS_WEIGHT = {"no": 0.0, "a_bit": 1.0, "yes": 2.5}
LIFT_FACTOR = {"fresh": 1.0, "ok": 1.0, "tired": 0.5}
TERRAIN = ("groomers", "moguls", "trees", "steeps", "park")


@dataclass(frozen=True)
class Preferences:
    enjoy: dict = field(default_factory=dict)  # green/blue/black -> love/like/meh
    challenge: int = 3                         # 1 keep it mellow .. 5 push me
    fall_concern: str = "medium"               # low/medium/high
    flats_bother: str = "no"                   # no/a_bit/yes (snowboarders)
    likes: tuple = ()
    avoids: tuple = ()
    energy: str = "ok"                         # fresh/ok/tired

    @classmethod
    def from_dict(cls, data):
        data = data or {}
        return cls(enjoy=dict(data.get("enjoy") or {}), challenge=int(data.get("challenge", 3)),
                   fall_concern=data.get("fall_concern", "medium"), flats_bother=data.get("flats_bother", "no"),
                   likes=tuple(data.get("likes") or ()), avoids=tuple(data.get("avoids") or ()),
                   energy=data.get("energy", "ok"))


def run_tags(feature):
    """Terrain tags from the map data, the steepness metrics and (if present) enrichment."""
    props, metrics = feature["properties"], feature.get("metrics") or {}
    tags = set(feature.get("tags") or ())
    if props.get("grooming") in ("classic", "classic+skating"):
        tags.add("groomers")
    if props.get("grooming") == "mogul":
        tags.add("moguls")
    if props.get("gladed") in (True, "yes"):
        tags.add("trees")
    if metrics.get("max_grade", 0) >= 50:
        tags.add("steeps")
    name = (props.get("name") or "").lower()
    if any(word in name for word in ("park", "pipe", "jib")):
        tags.add("park")
    return tags


def assess(feature, prefs):
    """(multiplier, reasons) for one run under these preferences."""
    metrics = feature.get("metrics") or {}
    group = difficulty_group(feature)
    grade = metrics.get("max_grade", 0.0)
    multiplier, good, bad = 1.0, [], []

    enjoy = prefs.enjoy.get(group, "like")
    multiplier *= ENJOY.get(enjoy, 1.0)
    if enjoy == "love":
        good.append(f"You love {group}s")
    elif enjoy == "meh":
        bad.append(f"You find {group}s less fun")

    target = TARGET_GRADE.get(max(1, min(5, prefs.challenge)), 35)
    excess = max(0.0, grade - target)
    if excess:
        multiplier *= 1 + excess / 20 * FALL_WEIGHT.get(prefs.fall_concern, 1.0)
        bad.append(f"Steeper than today's pick (max {grade:.0f}% grade)")
    elif grade < target - 12:
        # Well inside the comfort zone: fine, but less of a match than a run near it.
        multiplier *= 1 + min(0.4, (target - 12 - grade) / 25) * (2 if prefs.challenge >= 4 else 1)
        bad.append(f"Mellower than today's pick (max {grade:.0f}% grade)")
    else:
        good.append(f"Right pitch for today (max {grade:.0f}% grade)")

    if metrics.get("length_m"):
        flat_share = metrics.get("flat_m", 0.0) / metrics["length_m"]
        weight = FLATS_WEIGHT.get(prefs.flats_bother, 0.0)
        if weight and flat_share > 0.15:
            multiplier *= 1 + weight * flat_share
            bad.append(f"{flat_share:.0%} flat, you may need to skate")

    tags = run_tags(feature)
    for tag in tags & set(prefs.likes):
        multiplier *= 0.8
        good.append(f"{tag.capitalize()}, which you like")
    for tag in tags & set(prefs.avoids):
        multiplier *= 2.0
        bad.append(f"{tag.capitalize()}, which you avoid")
    if "chute" in tags and prefs.fall_concern != "low":
        multiplier *= 1.3 if prefs.fall_concern == "medium" else 1.8
        bad.append("Narrow chute")
    if "cat_track" in tags and FLATS_WEIGHT.get(prefs.flats_bother, 0):
        multiplier *= 1 + 0.2 * FLATS_WEIGHT[prefs.flats_bother]
        bad.append("Flat cat track")
    if "crowded" in tags and prefs.energy == "tired":
        multiplier *= 1.1
        bad.append("Often busy")
    if "park" in tags and "park" not in prefs.likes and "park" not in prefs.avoids:
        multiplier *= 1.6  # jumps and rails: only suggest to riders who want them
        bad.append("Terrain park")
    if feature.get("inferred"):
        good.append("Unrated on the trail map; rating estimated from steepness")
        if prefs.fall_concern == "high":
            multiplier *= 1.15
    return max(0.4, min(multiplier, 8.0)), good + bad


def edge_weight_factors(network, prefs):
    """feature_id -> multiplier for every run, plus the lift factor."""
    factors = {fid: assess(f, prefs)[0] for fid, f in network.features.items() if f["kind"] == "trail"}
    return factors, LIFT_FACTOR.get(prefs.energy, 1.0)
