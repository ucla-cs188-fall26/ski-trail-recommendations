<p align="center">
  <img src="Trail%20wise.png" alt="TrailWise logo: a skier carving down a snowy peak under an orange sunset sky" width="240">
</p>

# Mammoth Mountain ski trail recommendations

> **Final submission:** branch `main`, commit
> [`2c7d4f3`](https://github.com/ucla-cs188-fall26/ski-trail-recommendations/commit/2c7d4f3).
> To get started, see [Run the full app](#run-the-full-app).

A skier says how they ski and how they feel today; the app recommends runs that
fit them and routes them between two points on Mammoth Mountain, California.

- **Web app (`web/`)**: the main demo. Three-question onboarding (or "Try the demo
  as Alex"), Recommended runs filtered by area and terrain, and a full-screen 3D map
  with pins, step-by-step directions and routes coloured by difficulty.
- **Routing (`routing/`)**: a directed graph of Mammoth's runs and lifts, searched with
  Dijkstra. Ability is a hard filter; enjoyment, today's mood, fall worry and
  steepness change each run's cost. Gaps in the map data are bridged with short
  links graded by their own steepness (see [routing/README.md](routing/README.md)).
- **Backend (`backend/`)**: FastAPI serving map data, search, routes and recommendations.
- **Run notes (`scripts/enrich_runs.py`)**: an offline step that tags runs (groomed,
  moguls, trees, chute…) from web sources with Claude. The app only reads the saved
  file, so it never calls a model at run time.

The quickest way to see everything is [Run the full app](#run-the-full-app) below.
The static map viewer described next is the original prototype and is no longer
updated.

## Run the full app

Two terminals, from the repository root (Python 3.11+, Node 18+):

```bash
python3 -m venv .venv && .venv/bin/python -m pip install -e ".[dev]"
.venv/bin/python -m uvicorn backend.main:app --reload      # API on :8000
```

```bash
cd web && npm install && npm run dev                        # app on http://localhost:5173
```

Open http://localhost:5173 and choose **Try the demo as Alex**, or create an account.
Run the tests with `.venv/bin/python -m pytest -q` and `cd web && npm test`.

There are two ways to run the map:

| Mode | Command | Map URL | Directions |
| --- | --- | --- | --- |
| Static (no installs) | `python3 -m http.server 8000 --bind 127.0.0.1` | http://localhost:8000/maplibre/ | No |
| Backend API | `.venv/bin/python -m uvicorn backend.main:app --reload` | http://localhost:8000/ | Yes |

The static mode below works exactly as before. See
[Backend API and directions](#backend-api-and-directions) for the second mode.

## Quick start: view the map

You need Python 3, an internet connection, and a modern browser with WebGL
support. Viewing the MapLibre map does **not** require installing Python
packages, Node.js, or an API key.

1. Clone the repository and enter its root directory:

   ```bash
   git clone https://github.com/ucla-cs188-fall26/ski-trail-recommendations.git
   cd ski-trail-recommendations
   ```

   If you already have a checkout, open that folder instead. It may be named
   `all_slopes` locally. The root contains `README.md`, `maplibre/`, and `data/`.

2. Start a local development server **from the repository root**:

   ```bash
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

   On Windows, use `py -m http.server 8000 --bind 127.0.0.1` if `python3` is
   unavailable.

3. Open one of these links in your browser:

   | View | Local URL |
   | --- | --- |
   | **MapLibre 3D terrain (recommended)** | http://localhost:8000/maplibre/ |
   | MapLibre 2D fallback | http://localhost:8000/maplibre/?view=2d |
   | Folium map | http://localhost:8000/data/processed/mammoth_map.html |

Keep the server terminal running while viewing. Press **Ctrl+C** in that
terminal to stop it. After restarting your computer, start the server again.
Each teammate runs their own server; `localhost` refers to your own computer.
Do not open the MapLibre HTML directly with `file://`, because it needs to fetch
the GeoJSON through the local server.

## Using the map

- Drag to pan; scroll or pinch to zoom.
- Right-drag or Ctrl-drag to rotate and tilt the 3D view.
- Click a trail for its name and difficulty, or a lift for its name and type.
- Use the legend checkboxes to toggle the resort boundary and lift stations.
- Trails are green for easy/novice, blue for intermediate, black for
  advanced/expert, and gray for missing/other difficulty ratings.
- Red dashed lines show lifts marked operating in the dataset. This is not a
  live operating-status feed.

The map includes 197 runs and 28 operating lifts. The processed data also
contains one disused lift, hidden in MapLibre, and 43 spots.

## Troubleshooting

**`OSError: [Errno 48] Address already in use`** (or an equivalent port error):
another server is already using port 8000. Try the map link first. If it works,
use the existing server; you do not need to start a second one. If it serves a
different project, use another port from this repository's root:

```bash
python3 -m http.server 8001 --bind 127.0.0.1
```

Then open http://localhost:8001/maplibre/ (replace `8000` with `8001` in the
other links as well).

**Page not found or missing trail data:** check that the server was started in
the repository root and that these files are present:

```text
maplibre/index.html
maplibre/map.js
maplibre/map.css
data/processed/mammoth_runs.geojson
data/processed/mammoth_lifts.geojson
data/processed/mammoth_spots.geojson
data/processed/mammoth_ski_area.geojson
```

If the processed files are missing from your checkout, get them from the team
or regenerate them using the extraction instructions below.

**Terrain or background unavailable:** internet is needed for MapLibre and
external tiles. Try the 2D fallback link. The viewer automatically falls back
to 2D on elevation-tile errors and a plain background on basemap-tile errors.
The 2D view still needs WebGL and the MapLibre library to load.

**Saved changes do not appear:** refresh the browser. Use **Cmd+Shift+R** on
macOS or **Ctrl+Shift+R** on Windows/Linux for a hard refresh. HTML, CSS, and
JavaScript edits do not require restarting the server.

## Regenerating data and the Folium map (optional)

These steps are unnecessary if the processed GeoJSON and Folium HTML are
already available. The large raw datasets are only needed for extraction.

To extract Mammoth again, place the OpenSkiData exports `runs.geojson`,
`lifts.geojson`, `spots.geojson`, and `ski_areas.geojson` under `data/raw/`, then:

```bash
python3 scripts/extract_mammoth.py
```

To generate or refresh `data/processed/mammoth_map.html` on macOS/Linux:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements-visualization.txt
.venv/bin/python scripts/visualize_mammoth.py
```

On Windows, create the environment with `py -m venv .venv` and replace
`.venv/bin/python` with `.venv\Scripts\python.exe`.

MapLibre reads the processed GeoJSON directly; it has no generation or build
step. Camera settings, terrain providers, attribution, and implementation
details are documented in [maplibre/README.md](maplibre/README.md).

## Web app (sign-in + onboarding)

A Vite + React app for accounts, skier onboarding and profiles lives in [`web/`](web/README.md):

```bash
cd web && npm install && npm run dev
```

The **Map & route** tab, the meeting-point search, and the "Trail map ready" badges
read from the backend below. In dev, Vite proxies `/v1` and `/healthz` to
`http://127.0.0.1:8000`, so run both servers in two terminals:

```bash
.venv/bin/python -m uvicorn backend.main:app --reload   # repo root, port 8000
cd web && npm run dev                                    # http://localhost:5173
```

Without the backend, sign-in, onboarding and profile still work, and the map page
explains how to start the server. To use a backend hosted somewhere else, set
`VITE_API_BASE` (that backend then needs CORS enabled). The route's allowed
difficulties start from the profile's comfort ratings. The router has no separate
double black yet, so "Black" also includes double blacks.

## Backend API and directions

The backend (`backend/`) loads each resort listed in `data/resorts/*.json` once at
startup, keeps its routing graph in memory, and serves the map, the map data and
routes from one address. It does not modify `routing/` or the processed GeoJSON.

### Set up and run

Python 3.11 or newer is required. From the repository root:

```bash
python3 -m venv .venv  # skip if it already exists
.venv/bin/python -m pip install -e ".[dev]"
.venv/bin/python -m uvicorn backend.main:app --reload
```

On Windows use `py -m venv .venv` and `.venv\Scripts\python.exe`. Startup takes
a couple of seconds while the graph is built. Then open:

| What | URL |
| --- | --- |
| Map with directions | http://localhost:8000/ |
| Interactive API docs (try requests in the browser) | http://localhost:8000/docs |
| Health check | http://localhost:8000/healthz |

Stop the static `http.server` first if it is using port 8000, or add `--port 8001`.
The Folium map is not served by the backend; use the static server for it.

### Getting directions on the map

The web app (http://localhost:5173, see [Run the full app](#run-the-full-app)) is
the current version. The original viewer the backend serves at
http://localhost:8000/ still works but is no longer updated: type names in its
**Directions** panel, press **Get route**, and the route is drawn in orange.

- In the web app, every pick shows a pin and says which end it means ("Top of
  Broadway"), with a Top / Bottom toggle. You can also tap the map or drag pins.
- Untick Green, Blue or Black to keep the route off those runs (and off any gap
  link steeper than that).
- With the map-data gaps bridged, 729 of 756 lift-to-lift trips route on green and
  blue runs, and all 756 with every rating. When a route still fails, the message
  says where it gets stuck. To report one, add it to
  `data/resorts/mammoth.expected_routes.json` and run `scripts/gaps.py`.

### Endpoints

| Method and path | Returns |
| --- | --- |
| `GET /v1/resorts` | Resort list: id, name, camera, bounds |
| `GET /v1/resorts/{id}` | One resort plus feature counts and graph size |
| `GET /v1/resorts/{id}/features/{kind}` | GeoJSON for `runs`, `lifts`, `spots` or `ski_area` |
| `GET /v1/resorts/{id}/search?q=chair` | Lifts and trails matching a name |
| `POST /v1/resorts/{id}/routes` | Route summary, step-by-step `steps`, and route GeoJSON |
| `POST /v1/resorts/{id}/recommendations` | Runs ranked for a skier, with reasons; filter by `area` and `terrain` |
| `GET /v1/resorts/{id}/audit` | Full graph audit (same as `python -m routing audit`) |

The only resort id today is `mammoth`. Example route request, from the command line:

```bash
curl -s -X POST http://localhost:8000/v1/resorts/mammoth/routes \
  -H "Content-Type: application/json" \
  -d '{"start": {"coordinate": [-119.037769, 37.6406848]},
       "destination": {"coordinate": [-119.039052, 37.6338582]},
       "allow": ["green"]}'
```

`start` and `destination` each take either `coordinate` (`[longitude, latitude]`)
or `feature_id` (an `id` from `/search` or the GeoJSON) with an optional `end`
(`top` or `bottom`). Set `"snap": "nearest_allowed"` (up to `max_snap_m` 200) for
pins dropped by hand: the pin moves to the nearest run the skier allows, and
`start_snap` / `destination_snap` say where. The default `strict` snap keeps the
original 20 m rule. Optional `preferences` (enjoyment per rating, challenge 1–5,
fall concern, flats, terrain likes and avoids, energy) change run costs; see
`backend/schemas.py`. The response `status` is `ok`, `unreachable` (with `closest`,
where the route gets stuck), `snap_failed`, or `not_allowed` (a run picked by name
is one the skier hasn't allowed). All return HTTP 200 and a `message`; invalid input
returns 422.
Feature GeoJSON from the API omits the repeated `skiAreas`, `places` and `sources`
properties, which cuts the runs payload from 612 KB to 240 KB.

### Where things live

| Path | Purpose |
| --- | --- |
| `backend/main.py` | App, startup loading, all endpoints, serves `maplibre/` at `/` |
| `backend/resorts.py` | Reads resort manifests and builds each routing graph |
| `backend/schemas.py` | Request validation for routes |
| `data/resorts/mammoth.json` | Resort manifest: data files, camera, bounds, gap-link (`routing`) settings |
| `data/resorts/mammoth.areas.json` | Mountain areas for the Recommended runs filter (lifts grouped by base) |
| `data/resorts/mammoth.expected_routes.json` | Routes that must exist; checked by `tests/test_expected_routes.py` |
| `data/enriched/mammoth_runs.json` | Offline run notes from `scripts/enrich_runs.py` (optional) |
| `backend/recommend.py` | Recommended runs and mountain areas |
| `scripts/gaps.py` | Lists cut-off lifts and dead-end runs, worst first |
| `tests/test_api.py` | API tests |
| `pyproject.toml` | Dependencies for routing and the backend |

### Working on it

- Run all tests with `.venv/bin/python -m pytest -q`.
- `--reload` restarts the server when Python files change. Edits to `maplibre/`
  only need a browser refresh.
- To add reviewed connectors, create `data/resorts/mammoth.connectors.json` in the
  format described in [routing/README.md](routing/README.md) and set
  `"connectors": "mammoth.connectors.json"` in the manifest, then restart.
- `routing/` still assumes UTM zone 11N and Mammoth filenames. A second resort
  needs the projection made per-resort first.
- `fastapi`, `uvicorn` and `httpx` are not version-pinned yet; pin them once the
  team agrees on versions.

## Routing backend

See [routing/README.md](routing/README.md) for setup, coordinate queries, difficulty
filters, route GeoJSON, and graph validation. The backend uses downhill trail
edges and uphill lift rides, with lifts weighted at four times their length.
It reads the existing processed GeoJSON without changing the data or map viewers.

```bash
.venv/bin/python -m pip install -r routing/requirements.txt
.venv/bin/python -m pytest tests/test_routing.py -q
.venv/bin/python -m routing audit --output outputs/mammoth_routing_audit.json
```

With the strict defaults, the audit reports the missing station and trail connections
and the locally uphill segments in the source data. The backend turns on the
gap-bridging settings in `data/resorts/mammoth.json`; see *Bridging gaps in the map
data* in [routing/README.md](routing/README.md), and run `scripts/gaps.py` for the
remaining cut-off lifts and dead ends.

## Run notes (offline enrichment)

The map data has a rating and a 3D line for each run, but little about grooming,
moguls or character. `scripts/enrich_runs.py` asks Claude (Sonnet 5.5 by default),
using Anthropic's web search tool, what public sources say about each named run. It
writes structured tags, a one-line description, a confidence level and source URLs to
`data/enriched/mammoth_runs.json`.

- The backend only reads that file, so the app works offline and without a key.
- Only sourced claims with medium or high confidence affect ranking; low-confidence
  notes appear as text only.
- Every run starts with `reviewed: false`. Check safety-relevant tags (chutes, moguls
  on blues) and set `reviewed: true`.

```bash
.venv/bin/python -m pip install -e ".[enrich]"
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env          # repo root; gitignored
.venv/bin/python scripts/enrich_runs.py --limit 8    # a small batch first
.venv/bin/python scripts/enrich_runs.py              # the rest; skips runs already done
```

A full run over all 159 runs (batches of 4, at least one search per run, Sonnet 5.5
at high effort) costs about $10. The saved file was produced that way, with 8 runs
from Opus 5.5. Re-run single runs with `--names`, or only the runs without sources
with `--redo-not-found`.
