# NagarSetu V2 — Urban Intelligence Command Centre

**One City. One Network. Intelligent Decisions.**

NagarSetu V2 is a unified urban digital twin and operational decision-support prototype built for **IGNITE 2026**, integrating three problem statements on a shared state engine:

- **PS 4 — Public Transport Demand Forecasting & Dynamic Fleet Allocation**
- **PS 5 — Multi-Incident Emergency Intelligence & Constraint-Based Resource Allocation**
- **PS 10 — Dynamic Traffic Signal Optimization Using Simulated Traffic Conditions**

> **Prototype Disclaimer:** NagarSetu is an academic and hackathon decision-support prototype. All vehicle locations, passenger counts, signal queues, hospital bed counts, and emergency incidents are **SIMULATED**. It is not certified for live emergency dispatch, clinically validated medical triage, or live municipal traffic signal hardware control.

## Key Features in V2

- **Visakhapatnam Default Digital Twin**: 12 monitored junctions (`NAD Junction`, `Maddilapalem`, `Gajuwaka`, `Gopalapatnam`, `RTC Complex`, `Dwaraka Nagar`, `Asilmetta`, `Jagadamba`, `Hanumanthawaka`, `MVP Colony`, `Siripuram`, `Kurmannapalem`), 3 simulated hospitals (`King George Hospital`, `SevenHills Hospital`, `Apollo Hospitals Vizag`), 23 road segments, 12 bus stops, 4 routes (`28`, `10K`, `900K`, `400`), 12 buses, and 4 ambulances.
- **Google Maps Platform Integration (`@vis.gl/react-google-maps`)**: Live dark-styled vector map (`mapId="DEMO_MAP_ID"`), native `TrafficLayer`, zoom-dependent markers, `Route.computeRoutes()` emergency corridors, `Place.searchByText()` hub coordinate verification, and global Places API (New) autocomplete search to add custom monitoring hubs. Includes a clean **schematic fallback** when running offline or without a browser key.
- **Smooth Animated Tracking**: Separate `requestAnimationFrame` interpolation along route polylines with heading orientation, congestion slowdowns, and Follow Vehicle camera mode.
- **Command Centre Shell**: 56px top bar with global search & Alert Centre, collapsible left navigation rail, contextual right drawer (Junction Focus with 5 tabs, Vehicle Focus, Network Intelligence), collapsible Event Timeline, and compact Bottom Simulation Control Dock.
- **Unified Alert Centre**: Filterable alerts across Emergency, Traffic, Transit, Resource, Road, and System categories with acknowledgment and map focus actions.
- **9 Scenario Lab Presets (A–I)**: Including Scenario F (`Public Transport Overcrowding`) and multi-incident/corridor tests centered on Visakhapatnam hubs.
- **Deterministic Core + Optional Gemini Summaries**: All signal timings, routing, forecasting, and fleet/resource allocations are 100% deterministic TypeScript algorithms. Gemini (`gemini-helium`) is strictly optional via the server-side proxy for plain-language operator decision summaries.

## Architecture

- `src/data/cityPresets.ts` — Visakhapatnam (default), Vizianagaram, and Vijayawada networks + 9 scenarios (A–I).
- `src/engines/` — Pure deterministic engines (`transitEngine.ts`, `emergencyEngine.ts`, `trafficEngine.ts`, `routingEngine.ts`, `riskEngine.ts`, `orchestrator.ts`).
- `src/simulation/engine.ts` — Discrete-tick simulation loop and 3-strategy baseline comparison runner.
- `src/utils/geoInterpolation.ts` — Haversine distance, bearing, polyline length, interpolation, and schematic projection helpers.
- `src/store/cityStore.tsx` — Unified shared state, alerts, Google Places coordinate cache, live route polyline cache, camera controller, and operator workflows.
- `src/components/GoogleCityMap.tsx` / `src/components/CityMap.tsx` — Live Google Maps view with honest schematic fallback.
- `src/pages/` — Transit, Emergency (with route comparison), Traffic (with searchable/sortable 12-junction table), Scenario Lab, Impact Analytics (CSV export), Decision History, and Settings.

## Local Development & Verification

```bash
npm install
npm run dev       # Starts Express + Vite on port 3000
npm run build     # Production build
npm run lint      # TypeScript & lint verification
npx tsx --test src/tests/core.test.ts   # Deterministic engine & geo unit tests
```

## Environment Variables

Configure via `.env` or AI Studio Secrets (no secrets committed in source):

- `VITE_GOOGLE_MAPS_API_KEY` — Browser key for Google Maps JS API, Places API (New), and Routes SDK. Restrict by HTTP referrer and enabled APIs for production use.
- `GOOGLE_MAPS_API_KEY` — Optional server-side Routes API proxy key.
- `GEMINI_API_KEY` — Optional server-side key for decision record summaries.

## Google Maps Quota & Fallback

When using a demo Google Maps key in AI Studio, a sticky amber banner alerts operators if a quota error occurs (`OverQuotaMapError` / `QuotaExceededError` / `429`), and the map cleanly falls back to the junction-based schematic digital twin without breaking any simulation or dispatch workflows.
