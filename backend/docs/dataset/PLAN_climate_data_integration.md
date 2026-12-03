# Plan: Climate Data Integration & Standalone Advisory Model

**Core requirement driving this plan: the system must not depend on an external
API for its predictive capability. We already have the dataset (NASA POWER
climate data) needed to make that true — this plan is about actually using it
so the advisory/forecast logic can run standalone.**

This also satisfies the panel's written comment ("Use PAG-ASA climate data as
training data for the selected model"), but that comment is the smaller piece —
Phase 1 below builds the trained model, Phase 2 is what actually removes the
API dependency. See `commentAndsuggestionsLAst.md` for the full discussion notes
this plan responds to.

Notes from a later clarification, replacing earlier assumptions in this doc:

- The earlier "Python -> Keras" note was a misremembered detail from the
  colloquium, not an actual requirement. **No Keras / neural net work is in
  scope.** The existing scikit-learn classifier stays as the model architecture.
- The relationship between the local model and the external API should be
  **reversed from what it is today**: the local, climate-data-trained model
  should be the **primary** source for both forecast and advisory output: the
  external API (OpenWeatherMap for forecast, Gemini for advisory) becomes the
  **fallback**, used only to enrich/confirm when it's reachable — not something
  the system depends on to function.
- The historical dataset spans a known **Super El Niño period** (2023–2024).
  This should be visible wherever historical climate data is shown (Climate
  History, and any chart built from the CSV) — see the new Phase 2b below.

## Context / what we confirmed

- **Live current weather** (`weather.service.ts`) uses the OpenWeatherMap API. This
  stays as-is — it's a live reading, not something a static dataset can replace.
- **Forecast** (`weather.service.ts: getForecastOutlook`) is 100% OpenWeatherMap
  (One Call daily / 5-day forecast endpoints). No local model is involved. This is
  the part that is *not* standalone today.
- **Chatbot advisory** (`aiAnalysis.service.ts`) already ensembles two sources:
  a local Python/scikit-learn classifier (`components/AIModel/python`,
  `heat_advisory_model.joblib`) and the Gemini API. The local model is the
  "selected model" the panel comment refers to.
- The existing classifier predicts a **risk level** (safe/caution/extreme-caution/
  danger/extreme-danger) from a single weather snapshot. Its training data today
  comes from `weather_data` + `heat_index_logs` in the database (4695 rows), and
  is class-imbalanced: `danger` = 71 rows, `extreme-danger` = 8 rows out of 4695.
- PAG-ASA does not publish per-station data for Marikina, so the panel-approved
  alternative is NASA POWER reanalysis data for the school's coordinates:
  `backend/docs/dataset/POWER_Point_Daily_20240101_20261105_014d63N_121d12E_LST.csv`
  (`YEAR, DOY, T2M, T2M_MAX, T2M_MIN, RH2M`, 2024-01-01 through 2026-11-05, with a
  few trailing `-999` missing-value rows to filter out).
- This CSV is **not referenced anywhere in the codebase yet**.
- The CSV's shape (daily climate aggregates, no wind/pressure/heat_level) does not
  match the classifier's expected training row shape (`temperature_c,
  humidity_percent, wind_speed_mps, pressure_hpa, heat_index_c, heat_level,
  observed_at` — see `ai.py: load_rows_from_csv`), so it can't be fed in as-is.

## Phase 1 — Use the CSV as training data for the selected model (panel compliance)

Directly satisfies the written panel comment, without changing the model
architecture or the production ensemble flow.

1. Write a conversion step (small Python script or a new `ai.py` subcommand) that
   turns each CSV row into a training-compatible row:
   - `temperature_c` = `T2M`
   - `humidity_percent` = `RH2M`
   - `heat_index_c` = computed with the **same formula** the app already uses
     (must match `weather.service.ts` / `ai.py` exactly, so the model isn't trained
     against a different definition than it's scored against in production)
   - `heat_level` = derived from `heat_index_c` using the official thresholds
     (27 / 32 / 41 / 54 °C — the same bands `applySafetyRules` enforces)
   - `wind_speed_mps`, `pressure_hpa` = not present in this dataset; either
     default to a neutral value or adjust `load_rows_from_csv`/`build_dataset` to
     treat them as optional features for CSV-sourced rows
   - `observed_at` = derived from `YEAR` + `DOY`
   - Drop the trailing `-999` rows (missing data)
2. Merge these rows into the existing training set (the DB-sourced rows plus the
   new CSV-sourced rows), weighted so the larger historical dataset especially
   helps the underrepresented `danger`/`extreme-danger` classes.
3. Retrain with the existing `ai.py train` pipeline (already has SMOTE rebalancing,
   time-series split, calibration — no changes needed there).
4. Compare `training_report.json` before/after: check class balance and per-class
   precision/recall, especially for `danger` and `extreme-danger`, and watch for
   the existing "metrics may be inflated" warning getting worse, not better.
5. Document the dataset choice: add a short note (e.g. in
   `backend/docs/text/AI_ASSISTANT_HANDBOOK.md` or a new doc) stating PAG-ASA has
   no Marikina-specific station data, and that NASA POWER reanalysis data for the
   school's coordinates was used instead, with a link back to the panel comment
   that approved this alternative.

**Risk:** low. No architecture change, no new endpoints, no frontend change.

## Phase 2a — Make forecast and advisory standalone, API as fallback — DONE

This is the phase that actually removes the API dependency. It has two parts
that mirror each other: forecast (was 100% OpenWeatherMap) and chatbot
advisory (ensembles local model + Gemini).

**Forecast — done:**
1. Built `build_climatology.py` (in `backend/components/AIModel/python/`),
   which precomputes a 366-entry day-of-year table from the CSV — the average
   daily-max temperature and average humidity for each calendar day, smoothed
   over a +/-5 day window (the raw data only has 1-3 samples per exact day,
   the window brings that to 21-33). Output: `backend/src/knowledge/climatology.json`.
2. Added `backend/src/knowledge/climateClimatology.ts`, a lookup module
   (`getClimatologyForDate`) over that table.
3. `getForecastOutlook()` in `weather.service.ts` now has a
   `buildLocalClimateForecast()` path with **no network call at all**. It's
   used immediately when `OPENWEATHER_API_KEY` is missing, and as the catch-all
   when both the One Call and 5-day OpenWeather endpoints fail — previously
   that failure path would throw. Live data is still tried first and used
   when reachable (a real forecast beats a historical average), but the
   feature no longer depends on it.
4. Responses are labeled with `mode: 'local-climate-estimate'` (new) vs the
   existing `'onecall-daily'` / `'five-day-forecast'`, and each day carries
   `source: 'climate-estimate'` so the UI/audit log can tell which one
   produced a given answer. The old single-day `'current-api-no-key'` mode
   was removed — the multi-day climate estimate replaces it outright.
5. *Not done yet (Phase 3 territory):* a UI note when the forecast is running
   on the local-only estimate. The frontend doesn't currently read `mode` or
   `source` at all, so today it silently renders estimate days the same as
   live ones. Worth a small frontend follow-up.

**Chatbot advisory — done:**
6. Found the actual lever: `env.aiModelProvider` (`AI_MODEL_PROVIDER` env var)
   decides which source wins ties in `mergeAdvisoryResults` when both the
   local model and Gemini answer. Its **code default was `'gemini'`**,
   meaning Gemini was dominant. Flipped the default to `'python'` in
   `backend/src/config/environment.ts`. (The deployed `.env` already had
   `AI_MODEL_PROVIDER=python` set explicitly, so this didn't change live
   behavior — it just makes the code's own default match the intended
   policy, for anyone running without that `.env` override.)
7. Both the local model and Gemini still run in parallel on every advisory
   request (`generateEnsembleAdvisory` via `Promise.allSettled`) — Gemini
   still contributes content when reachable, it's just no longer the
   tie-breaker. If Gemini is unreachable, the local-model-only result is
   already a complete answer (confirmed via `generatePythonOnlyAdvisory`,
   which existed already and needed no changes.)

**Risk:** was medium going in; came out low because the levers for both parts
turned out to be small, targeted changes (one new fallback branch for
forecast, one flipped default for advisory) rather than a rewrite. Backend
typecheck and the existing Jest suite both pass after these changes.

## Phase 2b — Surface the Super El Niño period — DONE (adjusted from the
## original plan below)

The CSV's 2024 range sits inside the tail end of the 2023-2024 Super El Niño
episode. Original idea was a dynamic marker/band on the Climate History chart
wherever that date range appears.

**Correction found during implementation:** the admin/teacher/staff Heat
Index history page (`frontend/src/pages/HeatIndex.tsx`) only ever shows the
school's own live-collected data (daily/weekly/monthly rolling windows from
"now"), which never reaches back to 2023-2024. A marker conditioned on the
displayed date range would simply never fire — dead code, not a real feature.
The only place the El Niño period actually exists in this system is inside
the *training dataset*, not in anything rendered live.

Given that, the awareness goal is better served as a static, always-visible
explanation rather than a conditional chart overlay:

1. Added a new section, "Why the system expects extreme heat," to
   `frontend/src/pages/parentDash/ParentAdvisory.tsx` (parent-facing, per the
   project's own "who can see what" decision), explaining in plain language
   that the advisory model's training data includes the 2023-2024 Super El
   Niño period, so a high-risk reading isn't an overreaction — it reflects a
   real extreme-heat pattern the model has specifically learned from.
2. Did not change `getForecastOutlook()`'s climatology averaging (the
   original idea of down-weighting El Niño months): the forecast only ever
   looks a few days ahead from "today," never into the 2023-2024 window
   either, so this had the same "never actually triggers" problem as the
   chart marker. Left as a documented non-issue rather than solved.

**Risk:** low. Presentation-only, one new static section in an existing
page, no data-shape or scheduling changes.

## Phase 3 — Frontend items from the same notes — DONE

Carried over from `commentAndsuggestionsLAst.md`.

1. **Climate History date-range filter.** `heatIndexController.ts`'s
   `getHeatIndexHistory` now accepts optional `startDate`/`endDate` query
   params (`YYYY-MM-DD`) that replace the relative daily/weekly/monthly
   window with an explicit range, grouped by calendar day. No synthetic
   fallback data is generated for a custom range (unlike the relative-window
   fallback) - fabricating data for a date range the user deliberately picked
   would be misleading. `HeatIndex.tsx` adds a "Custom" button next to
   Daily/Weekly/Monthly that reveals two date inputs; covers month, week, day,
   or year lookups depending on the range picked, without needing separate
   controls for each granularity.
2. **Forecast visibility.** Added a "7-Day Forecast Outlook" card to
   `HeatIndex.tsx`, pulling from the same `/api/weather/forecast` endpoint
   the Front Screen kiosk already used. When the backend's Phase 2a local
   climate-estimate fallback is active (`mode: 'local-climate-estimate'`),
   the card shows a note that it's a historical estimate, not a live
   forecast - the frontend previously ignored `mode` entirely.

**Risk:** low. Additive UI and an additive, backward-compatible query param
on an existing endpoint; the existing period-based behavior is unchanged
when `startDate`/`endDate` are omitted.

## Suggested order

1. Phase 1 (fastest, lowest risk, directly answers the written panel comment,
   and is the prerequisite for Phase 2a — it reuses this same dataset and the
   same heat-index/heat-level logic).
2. **Phase 2a — this is the one that actually matters most: it's what makes the
   system standalone instead of API-dependent, with the API demoted to a
   fallback/enrichment role.** Treat Phase 1 as groundwork for this, not as the
   end goal.
3. Phase 2b (small, can ride along with 2a since it touches the same dataset
   and the same averaging logic).
4. Phase 3 (frontend, can run in parallel with any of the above once there's a
   forecast/history data shape to build against).
