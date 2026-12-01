"""Per-run terrain metrics computed from the trail's own 3D geometry.

Steepness is what makes two runs with the same rating feel different (P2:
"blues vary"), and it is the only terrain signal every run has.
"""
from .geometry import length

# Grade = rise / run, in percent. A 25 m window smooths vertex-level DEM noise.
WINDOW_M = 25.0
FLAT_GRADE = 4.0  # below this a snowboarder has to skate or unstrap

# Thresholds for unrated runs, from Mammoth's rated runs (median max grade:
# green ~18%, blue ~31%, black ~52%, double black ~82%).
INFER_GREEN_MAX = 24.0
INFER_BLUE_MAX = 40.0


def run_metrics(coordinates):
    """Length, vertical drop, average/max grade and flat length of a [lon, lat, z] line."""
    if len(coordinates) < 2:
        return {"length_m": 0.0, "vertical_m": 0.0, "avg_grade": 0.0, "max_grade": 0.0, "flat_m": 0.0}
    steps = [(length([a, b]), a[2] - b[2]) for a, b in zip(coordinates, coordinates[1:])]
    total = sum(d for d, _ in steps)
    # Sliding window over cumulative distance, so short vertex gaps don't spike.
    grades, flat = [], 0.0
    i, dist, drop = 0, 0.0, 0.0
    for d, dz in steps:
        dist += d
        drop += dz
        while i < len(steps) and dist - steps[i][0] >= WINDOW_M:
            dist -= steps[i][0]
            drop -= steps[i][1]
            i += 1
        if dist >= min(WINDOW_M, total) * 0.999:
            grades.append(abs(drop) / dist * 100)
    for d, dz in steps:
        if d > 0 and abs(dz) / d * 100 < FLAT_GRADE:
            flat += d
    vertical = coordinates[0][2] - coordinates[-1][2]
    return {"length_m": total, "vertical_m": abs(vertical),
            "avg_grade": abs(vertical) / total * 100 if total else 0.0,
            "max_grade": max(grades) if grades else 0.0, "flat_m": flat}


def infer_group(metrics):
    """Estimated green/blue/black for an unrated run, from its steepest section."""
    if metrics["max_grade"] <= INFER_GREEN_MAX:
        return "green"
    if metrics["max_grade"] <= INFER_BLUE_MAX:
        return "blue"
    return "black"
