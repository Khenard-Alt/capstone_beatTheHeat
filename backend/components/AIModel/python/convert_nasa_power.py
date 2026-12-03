"""Convert the NASA POWER daily climate CSV into the training-row format
`ai.py` already knows how to read (see `load_rows_from_csv`).

Why this exists: PAG-ASA does not publish a per-station dataset for Marikina,
so the capstone panel approved NASA POWER reanalysis data for the school's
coordinates as the training-data source instead (see
backend/docs/dataset/commentAndsuggestionsLAst.md and
backend/docs/dataset/PLAN_climate_data_integration.md, Phase 1).

What this script does, in plain terms:
1. Reads the raw NASA POWER CSV (it has a text header block before the actual
   data, and uses -999 to mark missing days — both are handled here).
2. For each day, picks the DAILY MAXIMUM temperature (T2M_MAX), not the daily
   average (T2M). We checked both: the average stays in the mild Caution/
   Extreme-Caution range all the way through the dataset and never produces a
   single Danger or Extreme-Danger day, which is exactly the data the existing
   model is short on. The daily max — closer to actual early-afternoon heat,
   which is when most outdoor-activity decisions get made — does produce
   meaningful Danger/Extreme-Danger coverage.
3. Computes heat index with the exact same formula the live backend uses
   (see weather.service.ts: calculateHeatIndexC), so the labels this script
   produces agree with what the running system would have calculated for the
   same reading.
4. Labels each day's heat_level using the same thresholds as
   backend/src/config/heatThresholds.ts (Caution 27, Extreme Caution 32,
   Danger 41, Extreme Danger 52 - the PAGASA Heat Index bands).
5. Writes a new CSV with the exact column names ai.py's training loader
   expects, so it can be merged straight into training with no further code
   changes.

Known approximations (documented so nobody mistakes this for sensor data):
- wind_speed_mps and pressure_hpa are not present in this dataset. They are
  filled with fixed, typical-for-Marikina placeholder values rather than left
  blank, because the training pipeline's SMOTE rebalancing step cannot handle
  missing values. These two features matter far less to heat index than
  temperature and humidity do.
- RH2M (humidity) is a daily average, not specifically the humidity at the
  moment T2M_MAX occurred. Pairing peak temperature with average-day humidity
  is an approximation, not a true paired reading.
- observed_at uses a fixed 2:00 PM Asia/Manila timestamp for every row (a
  reasonable stand-in for "when the daily max temperature happens"), not a
  measured timestamp.

Usage:
    python convert_nasa_power.py \
        --input "../../docs/dataset/POWER_Point_Daily_20240101_20261105_014d63N_121d12E_LST.csv" \
        --output "./nasa_power_training_rows.csv"
"""

from __future__ import annotations

import argparse
import csv
from datetime import datetime, timedelta, timezone
from pathlib import Path

MISSING_VALUE = -999.0

# Placeholder values for features this dataset doesn't provide. Chosen as
# unremarkable, mid-range values for the area rather than zero, so they don't
# distort the model's sense of "normal" wind/pressure.
PLACEHOLDER_WIND_SPEED_MPS = 3.0
PLACEHOLDER_PRESSURE_HPA = 1008.0

# Must match backend/src/config/heatThresholds.ts (PAGASA Heat Index bands).
SAFE_MAX = 27.0
CAUTION_MAX = 32.0
EXTREME_CAUTION_MAX = 41.0
DANGER_MAX = 52.0

PH_TZ = timezone(timedelta(hours=8))


def calculate_heat_index_c(temp_c: float, humidity_percent: float) -> float:
	"""Same Rothfusz regression as weather.service.ts: calculateHeatIndexC."""
	temp_f = (temp_c * 9) / 5 + 32
	hi_f = (
		-42.379
		+ 2.04901523 * temp_f
		+ 10.14333127 * humidity_percent
		- 0.22475541 * temp_f * humidity_percent
		- 0.00683783 * temp_f * temp_f
		- 0.05481717 * humidity_percent * humidity_percent
		+ 0.00122874 * temp_f * temp_f * humidity_percent
		+ 0.00085282 * temp_f * humidity_percent * humidity_percent
		- 0.00000199 * temp_f * temp_f * humidity_percent * humidity_percent
	)
	hi_c = (hi_f - 32) * 5 / 9
	if hi_c != hi_c:  # NaN check without importing math
		return temp_c
	return max(hi_c, temp_c)


def get_heat_level(heat_index_c: float) -> str:
	if heat_index_c < SAFE_MAX:
		return "safe"
	if heat_index_c < CAUTION_MAX:
		return "caution"
	if heat_index_c < EXTREME_CAUTION_MAX:
		return "extreme-caution"
	if heat_index_c < DANGER_MAX:
		return "danger"
	return "extreme-danger"


def day_of_year_to_date(year: int, doy: int) -> datetime:
	return datetime(year, 1, 1, 14, 0, 0, tzinfo=PH_TZ) + timedelta(days=doy - 1)


def find_data_start(lines: list[str]) -> int:
	"""NASA POWER CSVs have a free-text header block ending in -END HEADER-,
	followed by the real column-header line. Skip past both."""
	for index, line in enumerate(lines):
		if line.strip().upper().startswith("YEAR"):
			return index
	raise RuntimeError("Could not find the 'YEAR,DOY,...' header line in the input CSV.")


def convert(input_path: Path, output_path: Path) -> dict[str, int]:
	raw_lines = input_path.read_text(encoding="utf-8").splitlines()
	header_index = find_data_start(raw_lines)
	data_lines = raw_lines[header_index:]

	reader = csv.DictReader(data_lines)
	stats = {"total_rows": 0, "skipped_missing": 0, "written": 0}
	level_counts: dict[str, int] = {}

	with output_path.open("w", newline="", encoding="utf-8") as out_fh:
		writer = csv.DictWriter(
			out_fh,
			fieldnames=[
				"temperature_c",
				"humidity_percent",
				"wind_speed_mps",
				"pressure_hpa",
				"heat_index_c",
				"heat_level",
				"observed_at",
			],
		)
		writer.writeheader()

		for row in reader:
			stats["total_rows"] += 1
			try:
				year = int(row["YEAR"])
				doy = int(row["DOY"])
				t2m_max = float(row["T2M_MAX"])
				rh2m = float(row["RH2M"])
			except (KeyError, ValueError):
				stats["skipped_missing"] += 1
				continue

			if t2m_max == MISSING_VALUE or rh2m == MISSING_VALUE:
				stats["skipped_missing"] += 1
				continue

			heat_index_c = round(calculate_heat_index_c(t2m_max, rh2m), 1)
			heat_level = get_heat_level(heat_index_c)
			observed_at = day_of_year_to_date(year, doy).isoformat()

			writer.writerow({
				"temperature_c": round(t2m_max, 2),
				"humidity_percent": round(rh2m, 2),
				"wind_speed_mps": PLACEHOLDER_WIND_SPEED_MPS,
				"pressure_hpa": PLACEHOLDER_PRESSURE_HPA,
				"heat_index_c": heat_index_c,
				"heat_level": heat_level,
				"observed_at": observed_at,
			})
			stats["written"] += 1
			level_counts[heat_level] = level_counts.get(heat_level, 0) + 1

	stats.update(level_counts)
	return stats


def main() -> None:
	parser = argparse.ArgumentParser(description=__doc__)
	parser.add_argument("--input", required=True, help="Path to the raw NASA POWER CSV")
	parser.add_argument("--output", required=True, help="Path to write the converted, training-ready CSV")
	args = parser.parse_args()

	stats = convert(Path(args.input), Path(args.output))
	print("Conversion complete.")
	for key, value in stats.items():
		print(f"- {key}: {value}")


if __name__ == "__main__":
	main()
