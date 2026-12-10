# Plan: Chatbot Climate History Awareness

Follow-up to `PLAN_climate_data_integration.md`. All four phases there are
DONE — the dataset (NASA POWER, 2024-01-01 through 2026-11-05) now powers
training (Phase 1) and the forward-looking forecast (Phase 2a/2b/3). What it
does **not** power yet is the chatbot answering questions about the past.
Today the chatbot only has a `forecast` intent (future days). The literal
keyword `history` is currently treated as an **out-of-scope** signal in
`classifyScope()` — meant to catch "world history" type trivia, but it also
blocks genuine questions about the school's own climate history.

This doc lists every major addition identified, to be prioritized before
implementation starts.

## 1. New chatbot intent: `climate-history`

- Add a `climate-history` branch to `detectConversationIntent()` in
  `aiAnalysis.service.ts`, separate from the generic `history` out-of-scope
  keyword in `classifyScope()`. Trigger phrases: "noong", "last month",
  "last year", "nung 2024/2025", "average", "normal ba ito", "kumpara sa
  nakaraan".
- Two possible answer sources, not mutually exclusive:
  - **Seasonal/day-of-year average** — reuse `climateClimatology.ts` /
    `climatology.json` (already built, no new data needed). Answers
    "paano ang init noong Abril karaniwan?" type questions.
  - **Actual logged records** — query `ai_analysis_logs` (Supabase) or the
    local `audit-events.jsonl` fallback, or the raw CSV, for a specific date.
    Needed for "ano ang heat index noong March 15, 2025?" type questions
    that an average can't answer.

## 2. Comparison feature (current/forecast vs. historical average)

- "Mas mainit ba ngayon kumpara sa normal para sa petsang ito?" — compare
  current or forecast heat index against the climatology average for the
  same calendar day, and say whether today is above/below normal.
- Natural tie-in to the Super El Niño context already surfaced statically in
  `ParentAdvisory.tsx` (Phase 2b) — this would make that context dynamic and
  query-driven instead of a fixed explanatory paragraph.

## 3. Trend/pattern insight intent

- "Papalapit na ba tayo sa pinakamainit na bahagi ng taon?" — derive from the
  climatology table which months run hottest/coolest across 2024-2026, and
  answer pattern questions without needing a specific date.

## 4. Extend the existing `forecast` intent with historical context

- In the current 7-day outlook response, add a note like "X°C higher/lower
  than the historical average for these dates" by diffing each forecast day
  against `getClimatologyForDate()`.

## 5. Frontend: Climate History chart enhancements (`HeatIndex.tsx`)

- Overlay the climatology average line on the existing Custom date-range
  chart (Phase 3) so an outlier period is visually obvious.
- Add a "historical hottest/coldest month" summary card.

## 6. New shared API endpoint

- `/api/weather/climatology?date=` or `/api/weather/history-summary`, so the
  chatbot and the frontend chart both read the same logic instead of
  duplicating lookup code in two places.

## 7. Model/training follow-up

- Phase 1 already trains on the CSV, but the classifier takes a single
  weather snapshot with no seasonal feature. Consider adding month/day-of-year
  as an input feature so predictions vary appropriately by season, not just
  by instantaneous readings.

## Decisions (resolved)

1. **Answer sources:** both — seasonal/day-of-year average (climatology.json)
   and actual logged records (Supabase `ai_analysis_logs` / local
   `audit-events.jsonl` fallback / CSV) for specific-date questions.
2. **Comparison feature (item 2):** in scope for this pass, not deferred.
3. **Role scope:** applies uniformly to all chatbot surfaces (parent/teacher/
   principal/head-teacher) — no role-specific differentiation, since they
   already share the same `aiAnalysis.service.ts` logic and keeping one
   behavior is simpler to keep consistent.
4. **Priority order:** all of items 1-7 are in scope, including the Phase 1
   follow-up model retraining with a seasonal feature (item 7).

## Suggested build order

Given everything is in scope, sequence to minimize rework:

1. **Item 6** first — the shared `/api/weather/climatology` (or
   `history-summary`) endpoint — since items 1, 2, 4, and 5 all read from it.
2. **Item 1** — `climate-history` intent (both seasonal average and
   actual-record lookup) in `aiAnalysis.service.ts`, reading from the item 6
   endpoint/lookup module.
3. **Item 2** — current/forecast-vs-historical comparison, built on the same
   lookup once item 1's plumbing exists.
4. **Item 3** — trend/pattern intent (hottest/coolest month), same data
   source, no new plumbing needed.
5. **Item 4** — extend the existing `forecast` intent with the historical
   diff note, reusing item 2's comparison logic.
6. **Item 5** — frontend `HeatIndex.tsx` chart overlay + summary card,
   consuming the item 6 endpoint directly.
7. **Item 7** — retrain the classifier with a seasonal (month/day-of-year)
   input feature, via the existing `ai.py train` pipeline. Done last since
   it's independent of the chatbot/frontend work and carries its own
   evaluation step (compare `training_report.json` before/after per-class
   precision/recall, per the original plan's Phase 1 guidance).

## Item 8 — Whole-system awareness (expanded scope, confirmed)

Beyond climate, the chatbot should be aware of the rest of the system's data
domains too, not just weather/climate. Existing backend controllers cover:
`admin`, `announcements`, `campusAlert`, `incidents`, `notification(s)`,
`parentMessages`, `parentVerification`, `principal`, `school`,
`staffMessages`, `student`, `user`, in addition to `healthAdvisory`,
`heatIndex`, `weather`.

**Access-control approach:** the chatbot should surface only what the
querying user's role can already see through the existing APIs/permissions
— i.e. reuse the system's current role-based visibility rules rather than
invent new ones. (Per prior project decision: the incidents list is
intentionally school-wide for parents, not scoped to their own children —
the chatbot should be consistent with that, not add a stricter carve-out
that the rest of the UI doesn't have.)

**Sequencing note:** this is a materially larger effort than items 1-7 (each
domain needs its own retrieval/summarization path into the advisory prompt).
Climate history (items 1-7) is still the immediate build — item 8's domains
will be added incrementally afterward, one domain at a time, starting with
whichever the user prioritizes next.
