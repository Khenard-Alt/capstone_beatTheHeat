import climatologyData from './climatology.json';

// Precomputed day-of-year climate averages, generated offline from the NASA
// POWER climate dataset by
// backend/components/AIModel/python/build_climatology.py — see
// backend/docs/dataset/PLAN_climate_data_integration.md (Phase 2a) for why
// this exists: it lets the forecast answer with a historical seasonal
// estimate even when OpenWeatherMap is unreachable, instead of the forecast
// feature depending entirely on that external API.
//
// Each entry is a daily-max-temperature / average-humidity pair, averaged
// across all years in the dataset within an +/-5 day window of that
// calendar day (the raw dataset only spans ~3 years, so a single exact day
// only has 1-3 samples; the window brings that up to 21-33).
interface ClimatologyEntry {
	doy: number;
	avgMaxTempC: number;
	avgHumidityPercent: number;
	sampleCount: number;
}

const climatologyByDoy = new Map<number, ClimatologyEntry>(
	(climatologyData as ClimatologyEntry[]).map((entry) => [entry.doy, entry])
);

const dayOfYear = (date: Date): number => {
	const start = Date.UTC(date.getUTCFullYear(), 0, 1);
	const current = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
	return Math.floor((current - start) / 86_400_000) + 1;
};

/**
 * Returns the historical seasonal climate estimate for a given calendar date,
 * regardless of year — e.g. requesting any Dec 25 returns the same
 * climatology entry. Returns null only if the dataset had zero usable
 * samples anywhere near that day-of-year (shouldn't happen; every slot in
 * the 366-day table is populated).
 */
export const getClimatologyForDate = (date: Date): ClimatologyEntry | null => {
	const doy = dayOfYear(date);
	return climatologyByDoy.get(doy) ?? climatologyByDoy.get(Math.min(doy, 365)) ?? null;
};
