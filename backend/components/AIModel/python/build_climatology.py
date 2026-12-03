"""Build a day-of-year climatology table from the NASA POWER climate CSV.

This is the data behind Phase 2a's local, offline forecast estimate (see
backend/docs/dataset/PLAN_climate_data_integration.md). Instead of reading the
raw 1000+ row CSV on every forecast request, we precompute one number per
calendar day (366 of them) ahead of time and ship that small table with the
backend.

For each day-of-year, this averages T2M_MAX (daily max temperature) and RH2M
(daily average humidity) across all years in the dataset, within a +/- 5 day
window. The window exists because the raw dataset only has 1-3 samples for
any single exact day-of-year (it only spans ~3 years) - widening it to an
11-day window brings that up to 21-33 samples per day, which smooths out
day-to-day noise without blurring the season together.

Output: a JSON file consumed by backend/src/knowledge/climateClimatology.ts.

Usage:
    python build_climatology.py \
        --input "../../docs/dataset/POWER_Point_Daily_20240101_20261105_014d63N_121d12E_LST.csv" \
        --output "../../src/knowledge/climatology.json" \
        --window-days 5
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

MISSING_VALUE = -999.0
DAYS_IN_YEAR = 366  # include Feb 29 as a valid day-of-year slot


def find_data_start(lines: list[str]) -> int:
	for index, line in enumerate(lines):
		if line.strip().upper().startswith("YEAR"):
			return index
	raise RuntimeError("Could not find the 'YEAR,DOY,...' header line in the input CSV.")


def load_samples_by_doy(input_path: Path) -> dict[int, list[tuple[float, float]]]:
	raw_lines = input_path.read_text(encoding="utf-8").splitlines()
	data_lines = raw_lines[find_data_start(raw_lines):]
	reader = csv.DictReader(data_lines)

	samples_by_doy: dict[int, list[tuple[float, float]]] = defaultdict(list)
	for row in reader:
		try:
			doy = int(row["DOY"])
			t2m_max = float(row["T2M_MAX"])
			rh2m = float(row["RH2M"])
		except (KeyError, ValueError):
			continue
		if t2m_max == MISSING_VALUE or rh2m == MISSING_VALUE:
			continue
		samples_by_doy[doy].append((t2m_max, rh2m))

	return samples_by_doy


def build_climatology(
	samples_by_doy: dict[int, list[tuple[float, float]]],
	window_days: int,
) -> list[dict[str, object]]:
	entries = []
	for doy in range(1, DAYS_IN_YEAR + 1):
		window_samples: list[tuple[float, float]] = []
		for offset in range(-window_days, window_days + 1):
			neighbor_doy = ((doy - 1 + offset) % DAYS_IN_YEAR) + 1
			window_samples.extend(samples_by_doy.get(neighbor_doy, []))

		if not window_samples:
			continue

		avg_max_temp_c = sum(s[0] for s in window_samples) / len(window_samples)
		avg_humidity_percent = sum(s[1] for s in window_samples) / len(window_samples)

		entries.append({
			"doy": doy,
			"avgMaxTempC": round(avg_max_temp_c, 2),
			"avgHumidityPercent": round(avg_humidity_percent, 2),
			"sampleCount": len(window_samples),
		})

	return entries


def main() -> None:
	parser = argparse.ArgumentParser(description=__doc__)
	parser.add_argument("--input", required=True, help="Path to the raw NASA POWER CSV")
	parser.add_argument("--output", required=True, help="Path to write the climatology JSON")
	parser.add_argument("--window-days", type=int, default=5, help="+/- days to average around each day-of-year")
	args = parser.parse_args()

	samples_by_doy = load_samples_by_doy(Path(args.input))
	entries = build_climatology(samples_by_doy, args.window_days)

	output_path = Path(args.output)
	output_path.write_text(json.dumps(entries, indent=2), encoding="utf-8")

	print(f"Wrote {len(entries)} day-of-year entries to {output_path}")
	if entries:
		sample_counts = [e["sampleCount"] for e in entries]
		print(f"Samples per entry: min={min(sample_counts)}, max={max(sample_counts)}")


if __name__ == "__main__":
	main()
