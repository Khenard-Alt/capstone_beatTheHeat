"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.weatherService = void 0;
const axios_1 = __importDefault(require("axios"));
const environment_1 = require("../config/environment");
const auditLog_service_1 = require("./auditLog.service");
const heatThresholds_1 = require("../config/heatThresholds");
const climateClimatology_1 = require("../knowledge/climateClimatology");
// OpenWeather's free tier caps out at 60 calls/minute and 1,000,000/month.
// Every dashboard tab, the Front Screen kiosk, and the schedulers all read
// current-weather/forecast independently with no shared store, so without a
// cache each one hits OpenWeather directly — this keeps that fan-out from
// ever reaching the API more than once per cache window.
const CURRENT_WEATHER_CACHE_MS = 45 * 1000;
const FORECAST_CACHE_MS = 15 * 60 * 1000;
class WeatherService {
    constructor() {
        this.schoolLocationName = environment_1.env.schoolLocationName;
        this.currentWeatherCache = null;
        this.forecastCache = null;
    }
    async collectScheduledSnapshot(lat = environment_1.env.schoolLat, lon = environment_1.env.schoolLon) {
        return this.getCurrentWeather(lat, lon);
    }
    async backfillRecentDays(days, lat = environment_1.env.schoolLat, lon = environment_1.env.schoolLon, intervalHours = 3) {
        const requestedDays = Math.max(1, Math.floor(days));
        const normalizedInterval = Math.min(24, Math.max(1, Math.floor(intervalHours)));
        const snapshots = [];
        const failures = [];
        if (!(0, environment_1.hasWeatherApiKey)()) {
            return {
                requestedDays,
                intervalHours: normalizedInterval,
                inserted: 0,
                mode: 'current-api-no-key',
                failures: [
                    {
                        dayOffset: 0,
                        reason: 'OPENWEATHER_API_KEY is missing. Historical backfill requires an active OpenWeather key with timemachine access.',
                    },
                ],
                snapshots,
            };
        }
        for (let dayOffset = requestedDays; dayOffset >= 1; dayOffset -= 1) {
            const target = new Date();
            target.setUTCDate(target.getUTCDate() - dayOffset);
            target.setUTCHours(12, 0, 0, 0);
            const unixTime = Math.floor(target.getTime() / 1000);
            try {
                const dailySnapshots = await this.fetchHistoricalSnapshots(lat, lon, unixTime, normalizedInterval);
                for (const snapshot of dailySnapshots) {
                    snapshots.push(snapshot);
                    await this.persistSnapshot(snapshot);
                }
            }
            catch (error) {
                failures.push({
                    dayOffset,
                    reason: this.toErrorMessage(error),
                });
            }
        }
        return {
            requestedDays,
            intervalHours: normalizedInterval,
            inserted: snapshots.length,
            mode: 'onecall-timemachine',
            failures,
            snapshots,
        };
    }
    async getCurrentWeather(lat = environment_1.env.schoolLat, lon = environment_1.env.schoolLon) {
        const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
        if (this.currentWeatherCache && this.currentWeatherCache.key === cacheKey && this.currentWeatherCache.expiresAt > Date.now()) {
            return this.currentWeatherCache.snapshot;
        }
        if (!(0, environment_1.hasWeatherApiKey)()) {
            const snapshot = this.getFallbackWeather();
            await this.persistSnapshot(snapshot);
            this.currentWeatherCache = { key: cacheKey, expiresAt: Date.now() + CURRENT_WEATHER_CACHE_MS, snapshot };
            return snapshot;
        }
        try {
            const { data } = await axios_1.default.get('https://api.openweathermap.org/data/2.5/weather', {
                params: {
                    lat,
                    lon,
                    units: 'metric',
                    appid: environment_1.env.openWeatherApiKey,
                },
                timeout: 8000,
            });
            const snapshot = this.toSnapshot(data);
            await this.persistSnapshot(snapshot);
            this.currentWeatherCache = { key: cacheKey, expiresAt: Date.now() + CURRENT_WEATHER_CACHE_MS, snapshot };
            return snapshot;
        }
        catch (error) {
            console.error('OpenWeatherMap fetch failed, using fallback:', error);
            const snapshot = this.getFallbackWeather();
            await this.persistSnapshot(snapshot);
            this.currentWeatherCache = { key: cacheKey, expiresAt: Date.now() + CURRENT_WEATHER_CACHE_MS, snapshot };
            return snapshot;
        }
    }
    async getForecastOutlook(days = 7, lat = environment_1.env.schoolLat, lon = environment_1.env.schoolLon) {
        const requestedDays = Math.min(7, Math.max(1, Math.floor(days)));
        const cacheKey = `${requestedDays},${lat.toFixed(3)},${lon.toFixed(3)}`;
        if (this.forecastCache && this.forecastCache.key === cacheKey && this.forecastCache.expiresAt > Date.now()) {
            return this.forecastCache.result;
        }
        // The local climate-history estimate never depends on OpenWeatherMap, so
        // the forecast feature always has something to answer with even if the
        // API key is missing or the API itself is unreachable — see Phase 2a in
        // backend/docs/dataset/PLAN_climate_data_integration.md. Live data is
        // still preferred when it's reachable, since a real forecast beats a
        // historical average, but it's no longer required for this feature to
        // work at all.
        if (!(0, environment_1.hasWeatherApiKey)()) {
            const localResult = this.buildLocalClimateForecast(requestedDays);
            this.forecastCache = { key: cacheKey, expiresAt: Date.now() + FORECAST_CACHE_MS, result: localResult };
            return localResult;
        }
        const oneCallResult = await this.tryFetchOneCallForecast(requestedDays, lat, lon);
        if (oneCallResult) {
            this.forecastCache = { key: cacheKey, expiresAt: Date.now() + FORECAST_CACHE_MS, result: oneCallResult };
            return oneCallResult;
        }
        try {
            const fiveDayResult = await this.fetchFiveDayForecast(requestedDays, lat, lon);
            this.forecastCache = { key: cacheKey, expiresAt: Date.now() + FORECAST_CACHE_MS, result: fiveDayResult };
            return fiveDayResult;
        }
        catch (error) {
            console.warn('OpenWeather 5-day forecast also unavailable, falling back to local climate estimate:', this.toErrorMessage(error));
            const localResult = this.buildLocalClimateForecast(requestedDays);
            this.forecastCache = { key: cacheKey, expiresAt: Date.now() + FORECAST_CACHE_MS, result: localResult };
            return localResult;
        }
    }
    /**
     * Builds a forecast purely from the precomputed NASA POWER climatology
     * table (no network call) - a historical "what this day usually looks
     * like" estimate, not a real forecast. Used when OpenWeatherMap is
     * unavailable, so the feature degrades to a labeled estimate instead of
     * failing outright.
     */
    buildLocalClimateForecast(requestedDays) {
        const days = [];
        const today = new Date();
        for (let offset = 0; offset < requestedDays; offset++) {
            const targetDate = new Date(today);
            targetDate.setUTCDate(targetDate.getUTCDate() + offset);
            const climatology = (0, climateClimatology_1.getClimatologyForDate)(targetDate);
            if (!climatology)
                continue;
            const heatIndexC = Number(this.calculateHeatIndexC(climatology.avgMaxTempC, climatology.avgHumidityPercent).toFixed(1));
            days.push({
                source: 'climate-estimate',
                location: this.schoolLocationName,
                date: targetDate.toISOString().slice(0, 10),
                temperatureC: climatology.avgMaxTempC,
                humidityPercent: climatology.avgHumidityPercent,
                condition: 'Historical seasonal estimate',
                windSpeedMps: 0,
                pressureHpa: 0,
                heatIndexC,
                heatLevel: this.getHeatLevel(heatIndexC),
            });
        }
        return {
            requestedDays,
            mode: 'local-climate-estimate',
            location: this.schoolLocationName,
            days,
            notes: [
                'Live forecast data was unavailable. Showing a historical seasonal estimate built from NASA POWER climate data for this location, not a live forecast.',
            ],
        };
    }
    async fetchHistoricalSnapshots(lat, lon, unixTime, intervalHours) {
        const { data } = await axios_1.default.get('https://api.openweathermap.org/data/3.0/onecall/timemachine', {
            params: {
                lat,
                lon,
                dt: unixTime,
                units: 'metric',
                appid: environment_1.env.openWeatherApiKey,
            },
            timeout: 8000,
        });
        const points = (data.data ?? [])
            .filter((point) => typeof point.temp === 'number' && typeof point.humidity === 'number')
            .sort((a, b) => (a.dt ?? 0) - (b.dt ?? 0));
        if (points.length === 0) {
            throw new Error('Historical weather response did not include valid temp/humidity fields.');
        }
        const stride = Math.min(24, Math.max(1, Math.floor(intervalHours)));
        const snapshots = [];
        for (let index = 0; index < points.length; index += stride) {
            const point = points[index];
            snapshots.push(this.toHistoricalSnapshot(point, data.timezone, unixTime));
        }
        return snapshots;
    }
    async tryFetchOneCallForecast(requestedDays, lat, lon) {
        try {
            const { data } = await axios_1.default.get('https://api.openweathermap.org/data/3.0/onecall', {
                params: {
                    lat,
                    lon,
                    units: 'metric',
                    appid: environment_1.env.openWeatherApiKey,
                    exclude: 'minutely,hourly,alerts',
                },
                timeout: 8000,
            });
            const daily = (data.daily ?? [])
                .slice(0, requestedDays)
                .filter((day) => typeof day.dt === 'number' && typeof day.temp?.day === 'number');
            if (daily.length === 0) {
                return null;
            }
            const days = daily.map((day) => this.toDailyForecastDay(day, data.timezone));
            return {
                requestedDays,
                mode: 'onecall-daily',
                location: this.schoolLocationName,
                days,
                notes: ['Real forecast data fetched from OpenWeather One Call daily forecast.'],
            };
        }
        catch (error) {
            console.warn('OpenWeather One Call forecast unavailable, falling back to 5-day forecast:', this.toErrorMessage(error));
            return null;
        }
    }
    async fetchFiveDayForecast(requestedDays, lat, lon) {
        const { data } = await axios_1.default.get('https://api.openweathermap.org/data/2.5/forecast', {
            params: {
                lat,
                lon,
                units: 'metric',
                appid: environment_1.env.openWeatherApiKey,
            },
            timeout: 8000,
        });
        const grouped = new Map();
        for (const point of data.list ?? []) {
            if (!point.dt_txt || typeof point.main?.temp !== 'number') {
                continue;
            }
            const dateKey = point.dt_txt.slice(0, 10);
            const existing = grouped.get(dateKey);
            const hour = Number(point.dt_txt.slice(11, 13));
            if (!existing || Math.abs(hour - 12) < Math.abs(Number(existing.dt_txt?.slice(11, 13) ?? '0') - 12)) {
                grouped.set(dateKey, point);
            }
        }
        const sortedDays = Array.from(grouped.entries())
            .sort(([left], [right]) => left.localeCompare(right))
            .slice(0, requestedDays)
            .map(([dateKey, point]) => this.toFiveDayForecastDay(dateKey, point, data.city?.name));
        return {
            requestedDays,
            mode: 'five-day-forecast',
            location: this.schoolLocationName,
            days: sortedDays,
            notes: [
                'Real forecast data fetched from OpenWeather 5-day forecast endpoint.',
                sortedDays.length < requestedDays
                    ? `Only ${sortedDays.length} forecast day(s) were available from the API.`
                    : 'Forecast days grouped from 3-hour weather snapshots.',
            ],
        };
    }
    toDailyForecastDay(day, timezone) {
        const temperatureC = Number(day.temp?.day?.toFixed(1) ?? 0);
        const humidityPercent = Number(day.humidity?.toFixed(0) ?? 0);
        const heatIndexC = Number(this.calculateHeatIndexC(temperatureC, humidityPercent).toFixed(1));
        return {
            source: 'openweathermap',
            location: this.schoolLocationName,
            date: new Date((day.dt ?? Date.now() / 1000) * 1000).toISOString().slice(0, 10),
            temperatureC,
            humidityPercent,
            condition: day.weather?.[0]?.description ?? day.weather?.[0]?.main ?? timezone ?? 'forecast',
            windSpeedMps: Number((day.wind_speed ?? 0).toFixed(1)),
            pressureHpa: Number((day.pressure ?? 0).toFixed(0)),
            heatIndexC,
            heatLevel: this.getHeatLevel(heatIndexC),
        };
    }
    toFiveDayForecastDay(dateKey, point, cityName) {
        const temperatureC = Number(point.main?.temp?.toFixed(1) ?? 0);
        const humidityPercent = Number(point.main?.humidity?.toFixed(0) ?? 0);
        const heatIndexC = Number(this.calculateHeatIndexC(temperatureC, humidityPercent).toFixed(1));
        return {
            source: 'openweathermap',
            location: cityName ?? this.schoolLocationName,
            date: dateKey,
            temperatureC,
            humidityPercent,
            condition: point.weather?.[0]?.description ?? point.weather?.[0]?.main ?? 'forecast',
            windSpeedMps: Number((point.wind?.speed ?? 0).toFixed(1)),
            pressureHpa: Number((point.main?.pressure ?? 0).toFixed(0)),
            heatIndexC,
            heatLevel: this.getHeatLevel(heatIndexC),
        };
    }
    toHistoricalSnapshot(point, timezone, unixTime) {
        const temperatureC = Number(point.temp?.toFixed(1) ?? 0);
        const humidityPercent = Number(point.humidity?.toFixed(0) ?? 0);
        const heatIndexC = Number(this.calculateHeatIndexC(temperatureC, humidityPercent).toFixed(1));
        return {
            source: 'openweathermap',
            location: this.schoolLocationName,
            temperatureC,
            humidityPercent,
            condition: point.weather?.[0]?.description ?? point.weather?.[0]?.main ?? timezone ?? 'historical clear',
            windSpeedMps: Number((point.wind_speed ?? 0).toFixed(1)),
            pressureHpa: Number((point.pressure ?? 0).toFixed(0)),
            heatIndexC,
            heatLevel: this.getHeatLevel(heatIndexC),
            timestamp: new Date((point.dt ?? unixTime) * 1000).toISOString(),
        };
    }
    async persistSnapshot(snapshot) {
        try {
            await auditLog_service_1.auditLogService.logWeatherSnapshot(snapshot);
        }
        catch (error) {
            console.error('Failed to persist weather snapshot:', error);
        }
    }
    toSnapshot(data) {
        const temperatureC = Number(data.main.temp.toFixed(1));
        const humidityPercent = Number(data.main.humidity.toFixed(0));
        const heatIndexC = Number(this.calculateHeatIndexC(temperatureC, humidityPercent).toFixed(1));
        return {
            source: 'openweathermap',
            location: this.schoolLocationName,
            temperatureC,
            humidityPercent,
            condition: data.weather?.[0]?.description ?? data.weather?.[0]?.main ?? 'Unknown',
            windSpeedMps: Number((data.wind?.speed ?? 0).toFixed(1)),
            pressureHpa: Number((data.main?.pressure ?? 0).toFixed(0)),
            heatIndexC,
            heatLevel: this.getHeatLevel(heatIndexC),
            timestamp: new Date((data.dt ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
        };
    }
    getFallbackWeather() {
        const temperatureC = 34.2;
        const humidityPercent = 71;
        const heatIndexC = Number(this.calculateHeatIndexC(temperatureC, humidityPercent).toFixed(1));
        return {
            source: 'fallback',
            location: this.schoolLocationName,
            temperatureC,
            humidityPercent,
            condition: 'partly cloudy',
            windSpeedMps: 2.8,
            pressureHpa: 1008,
            heatIndexC,
            heatLevel: this.getHeatLevel(heatIndexC),
            timestamp: new Date().toISOString(),
        };
    }
    /**
     * Seasonal "what this calendar day usually looks like" estimate, derived
     * from the same NASA POWER climatology table the forecast fallback uses.
     * Backward-looking (any date, past or future) vs. getForecastOutlook()
     * which is strictly the next N days from today.
     */
    getClimatologySummary(date) {
        const climatology = (0, climateClimatology_1.getClimatologyForDate)(date);
        if (!climatology)
            return null;
        const heatIndexC = Number(this.calculateHeatIndexC(climatology.avgMaxTempC, climatology.avgHumidityPercent).toFixed(1));
        return {
            date: date.toISOString().slice(0, 10),
            location: this.schoolLocationName,
            avgMaxTempC: climatology.avgMaxTempC,
            avgHumidityPercent: climatology.avgHumidityPercent,
            heatIndexC,
            heatLevel: this.getHeatLevel(heatIndexC),
            sampleCount: climatology.sampleCount,
        };
    }
    /** Compares an observed/forecast heat index against the historical average for the same calendar day. */
    compareToClimatology(date, observedHeatIndexC) {
        const summary = this.getClimatologySummary(date);
        if (!summary)
            return null;
        const deltaC = Number((observedHeatIndexC - summary.heatIndexC).toFixed(1));
        const status = deltaC > 1 ? 'above-normal' : deltaC < -1 ? 'below-normal' : 'normal';
        return {
            date: summary,
            comparedToHeatIndexC: observedHeatIndexC,
            deltaC,
            status,
        };
    }
    /** Climatology summary for each calendar day in [startDate, endDate], inclusive. Capped at 400 days. */
    getClimatologyRange(startDate, endDate) {
        const results = [];
        const cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
        const end = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()));
        let guard = 0;
        while (cursor.getTime() <= end.getTime() && guard < 400) {
            const summary = this.getClimatologySummary(cursor);
            if (summary)
                results.push(summary);
            cursor.setUTCDate(cursor.getUTCDate() + 1);
            guard++;
        }
        return results;
    }
    /** Which calendar months run hottest/coolest across the climatology dataset. */
    getClimatologyTrend() {
        const months = (0, climateClimatology_1.listClimatologyMonthlySummary)().map((month) => {
            const heatIndexC = Number(this.calculateHeatIndexC(month.avgMaxTempC, month.avgHumidityPercent).toFixed(1));
            return {
                month: month.month,
                avgMaxTempC: month.avgMaxTempC,
                avgHumidityPercent: month.avgHumidityPercent,
                heatIndexC,
                heatLevel: this.getHeatLevel(heatIndexC),
            };
        });
        const hottestMonth = [...months].sort((a, b) => b.heatIndexC - a.heatIndexC)[0];
        const coolestMonth = [...months].sort((a, b) => a.heatIndexC - b.heatIndexC)[0];
        return { months, hottestMonth, coolestMonth };
    }
    calculateHeatIndexC(tempC, humidity) {
        const tempF = (tempC * 9) / 5 + 32;
        const hiF = -42.379 +
            2.04901523 * tempF +
            10.14333127 * humidity -
            0.22475541 * tempF * humidity -
            0.00683783 * tempF * tempF -
            0.05481717 * humidity * humidity +
            0.00122874 * tempF * tempF * humidity +
            0.00085282 * tempF * humidity * humidity -
            0.00000199 * tempF * tempF * humidity * humidity;
        const hiC = ((hiF - 32) * 5) / 9;
        return Number.isFinite(hiC) ? Math.max(hiC, tempC) : tempC;
    }
    getHeatLevel(heatIndexC) {
        const thresholds = (0, heatThresholds_1.getHeatThresholds)();
        if (heatIndexC < thresholds.safeMax)
            return 'safe';
        if (heatIndexC < thresholds.cautionMax)
            return 'caution';
        if (heatIndexC < thresholds.extremeCautionMax)
            return 'extreme-caution';
        if (heatIndexC < thresholds.dangerMax)
            return 'danger';
        return 'extreme-danger';
    }
    toErrorMessage(error) {
        if (axios_1.default.isAxiosError(error)) {
            const status = error.response?.status;
            const payload = typeof error.response?.data === 'string'
                ? error.response.data
                : JSON.stringify(error.response?.data ?? {});
            return `OpenWeather error${status ? ` (${status})` : ''}: ${payload}`;
        }
        return error instanceof Error ? error.message : 'Unknown historical backfill error';
    }
}
exports.weatherService = new WeatherService();
//# sourceMappingURL=weather.service.js.map