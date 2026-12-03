"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getHeatIndexHistory = void 0;
const supabase_1 = require("../config/supabase");
const weather_service_1 = require("../services/weather.service");
const fallbackHistory = async (period, limit) => {
    const snapshot = await weather_service_1.weatherService.getCurrentWeather();
    const count = period === 'daily' ? Math.min(limit || 24, 24) : period === 'weekly' ? Math.min(limit || 7, 7) : Math.min(limit || 30, 30);
    const stepMs = period === 'daily' ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    return Array.from({ length: count }).map((_, idx) => {
        const t = count - 1 - idx;
        const observedAt = new Date(Date.now() - t * stepMs);
        const wave = Math.sin((idx / Math.max(count, 1)) * Math.PI * 2);
        const avgTemp = Number((snapshot.temperatureC + wave * 2.2).toFixed(1));
        const avgHumidity = Number((Math.max(45, Math.min(95, snapshot.humidityPercent - wave * 6))).toFixed(1));
        const avgHeatIndex = Number((Math.max(avgTemp, snapshot.heatIndexC + wave * 3)).toFixed(1));
        return {
            time: period === 'daily' ? observedAt.toISOString() : observedAt.toISOString().slice(0, 10),
            avgTemp,
            avgHumidity,
            avgHeatIndex,
            minHeatIndex: Number((avgHeatIndex - 1.8).toFixed(1)),
            maxHeatIndex: Number((avgHeatIndex + 1.8).toFixed(1)),
        };
    });
};
const getHeatIndexHistory = async (req, res, next) => {
    try {
        const period = req.query.period || 'daily';
        const limit = parseInt(req.query.limit) || 7;
        // Custom date-range filtering (Climate History: filter by month/week/
        // day/year) - when both are given, they replace the relative
        // daily/weekly/monthly windows below with an explicit [startDate,
        // endDate] range instead.
        const startDateParam = typeof req.query.startDate === 'string' ? req.query.startDate : null;
        const endDateParam = typeof req.query.endDate === 'string' ? req.query.endDate : null;
        const customRangeStart = startDateParam ? new Date(`${startDateParam}T00:00:00.000Z`) : null;
        const customRangeEnd = endDateParam ? new Date(`${endDateParam}T23:59:59.999Z`) : null;
        const isCustomRange = customRangeStart !== null &&
            customRangeEnd !== null &&
            !Number.isNaN(customRangeStart.getTime()) &&
            !Number.isNaN(customRangeEnd.getTime()) &&
            customRangeStart.getTime() <= customRangeEnd.getTime();
        const client = (0, supabase_1.getSupabaseAdminClient)();
        if (!client) {
            // A custom historical range has no meaningful synthetic substitute —
            // fabricating data for a specific date range the user picked would be
            // actively misleading, unlike the relative-window fallback below.
            if (isCustomRange) {
                res.status(200).json({
                    success: true,
                    message: 'Database not configured; no historical data available for the requested date range.',
                    data: [],
                    metadata: { startDate: startDateParam, endDate: endDateParam, count: 0 },
                });
                return;
            }
            const data = await fallbackHistory(period, limit);
            res.status(200).json({
                success: true,
                message: 'Serving fallback heat history (database not configured)',
                data,
                metadata: {
                    period,
                    limit,
                    count: data.length,
                },
            });
            return;
        }
        let data = [];
        let error = null;
        // Scope the query to the requested period BEFORE capping row count —
        // pulling only the latest 500 rows regardless of period starved
        // weekly/monthly of any data older than a few hours once heat index
        // logging ran frequently, since those rows never made it past the cap.
        const periodCutoff = isCustomRange
            ? customRangeStart
            : new Date(Date.now() - (period === 'daily' ? 24 : period === 'weekly' ? 7 * 24 : 30 * 24) * 60 * 60 * 1000);
        const periodRowCap = isCustomRange ? 20000 : period === 'daily' ? 2000 : period === 'weekly' ? 5000 : 10000;
        // Fetch heat index logs and optional linked weather rows by weather_data_id.
        let historyQuery = client
            .from('heat_index_logs')
            .select('created_at, observed_at, weather_data_id, heat_index_c, heat_level')
            .gte('created_at', periodCutoff.toISOString());
        if (isCustomRange) {
            historyQuery = historyQuery.lte('created_at', customRangeEnd.toISOString());
        }
        const { data: rawLogs, error: fetchError } = await historyQuery
            .order('created_at', { ascending: false })
            .limit(periodRowCap);
        error = fetchError;
        if (!error && rawLogs) {
            const weatherIds = rawLogs
                .map((log) => log.weather_data_id)
                .filter((id) => typeof id === 'string');
            let weatherById = new Map();
            if (weatherIds.length > 0) {
                // Chunk the .in() lookup — passing all IDs (up to 500) in a single
                // query blows past the URL/header size limit and fails silently,
                // which previously made every avgTemp/avgHumidity come back as 0.
                const uniqueWeatherIds = Array.from(new Set(weatherIds));
                const CHUNK_SIZE = 100;
                const chunks = [];
                for (let i = 0; i < uniqueWeatherIds.length; i += CHUNK_SIZE) {
                    chunks.push(uniqueWeatherIds.slice(i, i + CHUNK_SIZE));
                }
                const chunkResults = await Promise.all(chunks.map((chunk) => client
                    .from('weather_data')
                    .select('id, temperature_c, humidity_percent')
                    .in('id', chunk)));
                for (const { data: weatherRows, error: weatherError } of chunkResults) {
                    if (weatherError) {
                        // We log the error but continue as we can fallback to 0/empty values for missing weather
                        console.error('Weather data fetch error in history:', weatherError);
                        continue;
                    }
                    for (const row of weatherRows || []) {
                        weatherById.set(row.id, row);
                    }
                }
            }
            // Group data by period
            const grouped = new Map();
            rawLogs.forEach((log) => {
                const observedAt = log.observed_at || log.created_at;
                const date = new Date(observedAt);
                let key;
                if (isCustomRange) {
                    // Explicit range: membership is the [startDate, endDate] bounds
                    // already applied in the query, not a relative "daysAgo" window.
                    // Always grouped by calendar day - a custom range is typically
                    // wider than a day, and per-hour buckets would be unreadable.
                    key = date.toISOString().slice(0, 10);
                    if (!grouped.has(key))
                        grouped.set(key, []);
                    grouped.get(key).push(log);
                }
                else if (period === 'daily') {
                    // Last 24 hours, grouped by hour
                    const hoursAgo = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60));
                    if (hoursAgo <= 24) {
                        key = date.toISOString().slice(0, 13) + ':00:00';
                        if (!grouped.has(key))
                            grouped.set(key, []);
                        grouped.get(key).push(log);
                    }
                }
                else if (period === 'weekly') {
                    // Last 7 days, grouped by day
                    const daysAgo = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
                    if (daysAgo <= 7) {
                        key = date.toISOString().slice(0, 10);
                        if (!grouped.has(key))
                            grouped.set(key, []);
                        grouped.get(key).push(log);
                    }
                }
                else {
                    // Monthly (last 30 days), grouped by day
                    const daysAgo = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
                    if (daysAgo <= 30) {
                        key = date.toISOString().slice(0, 10);
                        if (!grouped.has(key))
                            grouped.set(key, []);
                        grouped.get(key).push(log);
                    }
                }
            });
            // Only return aggregated data if we actually have matches for the requested period
            if (grouped.size > 0) {
                // Aggregate grouped data
                data = Array.from(grouped.entries())
                    .map(([time, records]) => {
                    const temps = records
                        .map((r) => weatherById.get(r.weather_data_id)?.temperature_c ?? 0)
                        .filter((t) => t > 0);
                    const humidities = records
                        .map((r) => weatherById.get(r.weather_data_id)?.humidity_percent ?? 0)
                        .filter((h) => h > 0);
                    const heatIndexes = records.map((r) => Number(r.heat_index_c) || 0);
                    const avgTemp = temps.length > 0
                        ? temps.reduce((a, b) => a + b, 0) / temps.length
                        : 0;
                    const avgHumidity = humidities.length > 0
                        ? humidities.reduce((a, b) => a + b, 0) / humidities.length
                        : 0;
                    const avgHeatIndex = heatIndexes.length > 0
                        ? heatIndexes.reduce((a, b) => a + b, 0) / heatIndexes.length
                        : 0;
                    const minHeatIndex = heatIndexes.length > 0 ? Math.min(...heatIndexes) : 0;
                    const maxHeatIndex = heatIndexes.length > 0 ? Math.max(...heatIndexes) : 0;
                    return {
                        time,
                        avgTemp: Math.round(avgTemp * 10) / 10,
                        avgHumidity: Math.round(avgHumidity * 10) / 10,
                        avgHeatIndex: Math.round(avgHeatIndex * 10) / 10,
                        minHeatIndex: Math.round(minHeatIndex * 10) / 10,
                        maxHeatIndex: Math.round(maxHeatIndex * 10) / 10,
                    };
                })
                    .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
            }
            else if (!isCustomRange) {
                // If no real data for the period, use fallback generated data.
                // Not done for a custom range - see the no-client branch above for why.
                data = await fallbackHistory(period, limit);
            }
        }
        else if (rawLogs && rawLogs.length === 0 && !isCustomRange) {
            // No logic error, just no logs in DB yet
            data = await fallbackHistory(period, limit);
        }
        if (error && data.length === 0) {
            res.status(500).json({
                success: false,
                message: 'Failed to fetch heat index history',
                error: error.message,
            });
            return;
        }
        res.status(200).json({
            success: true,
            data,
            metadata: isCustomRange
                ? { startDate: startDateParam, endDate: endDateParam, count: data.length }
                : { period, limit, count: data.length },
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getHeatIndexHistory = getHeatIndexHistory;
//# sourceMappingURL=heatIndexController.js.map