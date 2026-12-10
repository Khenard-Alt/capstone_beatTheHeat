# AI Components and Libraries Used — Beat The Heat

This explains the AI/ML part of the system: what it actually does, which
libraries it's built on, and why each one was chosen. It covers the two AI
components in the project — the **local heat-risk classifier** (Python) and
the **chatbot advisory ensemble** (which combines that classifier with
Gemini) — and does not cover the rest of the web app (React frontend,
Express/Node backend, Supabase database), which are not AI components.

## 1. Overview: two AI components, not one

| Component | What it does | Where |
|---|---|---|
| **Local classifier** | Predicts a heat-risk level (safe / caution / extreme-caution / danger / extreme-danger) from a weather reading | `backend/components/AIModel/python/ai.py` |
| **Chatbot advisory ensemble** | Answers a parent/teacher/principal's natural-language question, combining the local classifier's prediction with Gemini (when reachable) | `backend/src/services/aiAnalysis.service.ts` |

The system is designed so the **local classifier is the primary source**,
and the external Gemini API is a fallback/enrichment layer — the chatbot
still works, in a reduced form, with no internet access or API key at all.

## 2. The local classifier — libraries and why

This lives in `backend/components/AIModel/python/ai.py`. It is a trained
scikit-learn model, not an LLM: it takes a handful of numeric weather values
and outputs one of five risk categories.

| Library | Version | What it's used for |
|---|---|---|
| **scikit-learn** | 1.8.0 | The actual classifier: an `XGBClassifier` (see below) wrapped in `CalibratedClassifierCV` for probability calibration, plus train/test splitting utilities (`StratifiedKFold`, `TimeSeriesSplit`, `train_test_split`), `classification_report` for evaluation, and `compute_class_weight` for class imbalance handling. |
| **XGBoost** | 3.2.0 | The core model algorithm (gradient-boosted decision trees), via `XGBClassifier`. Chosen over a plain scikit-learn model because it handles the tabular, moderately-sized dataset well and has strong out-of-the-box performance on imbalanced classification. |
| **imbalanced-learn (imblearn)** | 0.14.1 | `SMOTE` (Synthetic Minority Oversampling) to address class imbalance — the real-world data has far fewer "danger"/"extreme-danger" readings than "safe"/"caution" ones, and without this the model would under-predict the dangerous classes. |
| **pandas** | 3.0.3 | Loading and shaping the training data (CSV rows and database rows) into feature tables (`DataFrame`), date parsing, and the day-of-year/month feature engineering. |
| **NumPy** | 2.4.6 | Underlying numeric arrays for model input/output (scikit-learn and XGBoost both consume NumPy arrays). |
| **SciPy** | (via `scipy.stats`) | `randint` and `uniform` distributions used only during hyperparameter *tuning* (`RandomizedSearchCV`), not in normal training/inference. |
| **joblib** | 1.5.3 | Serializes the trained model to `heat_advisory_model.joblib` so it can be saved once and loaded instantly on every prediction, instead of retraining per request. |
| **psycopg2-binary** | 2.9.12 | Connects directly to the Postgres database (Supabase) to pull historical weather + heat-index rows as training data. |

**Training data sources:** the school's own logged weather/heat-index
readings (database), plus a converted NASA POWER climate dataset (2024-01-01
through 2026-11-05, the school's coordinates) used to boost the amount of
historical extreme-heat examples the model learns from — see
`backend/docs/dataset/PHASE1_climate_data_training.md` for the full
rationale and panel-approval context.

**Input features:** temperature (°C), humidity (%), wind speed (m/s),
pressure (hPa), heat index (°C), and — as of the most recent retrain — the
calendar month, so the model can factor in seasonality rather than treating
every reading as if it came from the same time of year.

**Output:** a risk level, which the system also cross-checks against fixed
PAGASA Heat Index thresholds (`applySafetyRules` in `aiAnalysis.service.ts`)
before it's shown to a user — the model's prediction is never shown
unverified.

## 3. The chatbot advisory ensemble — libraries and why

This lives in `backend/src/services/aiAnalysis.service.ts` (TypeScript,
Node.js backend). Its job is to take a natural-language question and return
a structured advisory (summary, risk level, recommended actions, safety
tips).

| Library/service | What it's used for |
|---|---|
| **Google Gemini API** (`gemini-3.6-flash` / `gemini-flash-latest` / `gemini-2.0-flash-lite`, tried in that order) | The large-language-model layer: understands free-form questions and generates a natural-language advisory response, given the current weather and a system prompt describing the project's scope and rules. |
| **axios** | The HTTP client used to call the Gemini API (and nothing else AI-related — it's a general-purpose HTTP library, not an AI library itself). |
| **`child_process.execFile`** (Node.js built-in, not a third-party library) | Runs the Python classifier (`ai.py predict`) as a subprocess and reads its JSON output, so the Node.js backend can use the Python-trained model without reimplementing it in JavaScript. |

**Why an ensemble instead of just Gemini:** a general-purpose LLM like
Gemini has no access to this school's actual historical weather data and no
guarantee of staying within scope, so its output alone isn't reliable enough
for a safety-critical advisory. The local classifier is trained specifically
on this project's own data and thresholds, so it anchors the final answer;
Gemini's contribution is merged in and then re-checked against the same
fixed heat-index thresholds before anything is returned.

**Rule-based logic (no ML/LLM library involved):** a large part of
`aiAnalysis.service.ts` is deterministic, hand-written logic — intent
detection (is this a greeting? a forecast question? an El Niño question?),
scope filtering (reject out-of-scope topics like politics or homework help),
and the historical-climate lookups (`climate-history` intent,
`weather.service.ts`'s climatology functions). These don't use any ML
library at all; they're plain TypeScript conditionals and data lookups
against the precomputed NASA POWER climatology table
(`backend/src/knowledge/climatology.json`).

## 4. Summary table for a quick answer in class

| Question | Answer |
|---|---|
| What's the ML algorithm? | XGBoost (gradient-boosted trees), via scikit-learn's wrapper |
| What handles class imbalance? | SMOTE (imbalanced-learn) |
| What's the LLM? | Google Gemini (fallback/enrichment only, not the primary decision-maker) |
| What language is the ML model written in? | Python |
| What language is the chatbot orchestration written in? | TypeScript (Node.js) |
| How do they talk to each other? | Node.js spawns the Python script as a subprocess and reads its JSON output |
| Is there a neural network? | No — the earlier "Keras" idea discussed in planning was dropped; the model is tree-based (XGBoost), not deep learning |
| Does the chatbot need internet to work at all? | No — if Gemini and even the OpenWeather API are both unreachable, the system still answers using the local classifier and the precomputed climatology data |
