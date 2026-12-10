"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runWeatherBackfill = exports.runScheduledSnapshot = exports.getClimatologyTrend = exports.getClimatologyRange = exports.getClimatologySummary = exports.getWeatherForecast = exports.getCurrentWeather = void 0;
const weather_service_1 = require("../services/weather.service");
const environment_1 = require("../config/environment");
const getSchedulerTokenFromRequest = (req) => {
    const headerToken = req.header('x-scheduler-token');
    if (headerToken) {
        return headerToken;
    }
    const authHeader = req.header('authorization') ?? '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
        return authHeader.slice(7).trim();
    }
    return '';
};
const ensureSchedulerAuth = (req, res) => {
    if (!(0, environment_1.hasWeatherSchedulerToken)()) {
        res.status(503).json({
            success: false,
            message: 'WEATHER_SCHEDULER_TOKEN is not configured on the server.',
        });
        return false;
    }
    const providedToken = getSchedulerTokenFromRequest(req);
    if (!providedToken || providedToken !== environment_1.env.weatherSchedulerToken) {
        res.status(401).json({
            success: false,
            message: 'Invalid or missing scheduler token.',
        });
        return false;
    }
    return true;
};
const getCurrentWeather = async (_req, res, next) => {
    try {
        const weather = await weather_service_1.weatherService.getCurrentWeather();
        res.status(200).json({
            success: true,
            data: weather,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getCurrentWeather = getCurrentWeather;
const getWeatherForecast = async (req, res, next) => {
    try {
        const rawDays = Number(req.query.days ?? 7);
        const days = Number.isFinite(rawDays) ? Math.min(7, Math.max(1, Math.floor(rawDays))) : 7;
        const forecast = await weather_service_1.weatherService.getForecastOutlook(days);
        res.status(200).json({
            success: true,
            data: forecast,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getWeatherForecast = getWeatherForecast;
const getClimatologySummary = async (req, res, next) => {
    try {
        const rawDate = typeof req.query.date === 'string' ? req.query.date : undefined;
        const targetDate = rawDate ? new Date(rawDate) : new Date();
        if (Number.isNaN(targetDate.getTime())) {
            res.status(400).json({
                success: false,
                message: 'Invalid date query param. Expected a parseable date string (e.g. YYYY-MM-DD).',
            });
            return;
        }
        const summary = weather_service_1.weatherService.getClimatologySummary(targetDate);
        if (!summary) {
            res.status(404).json({
                success: false,
                message: 'No climatology data available for that date.',
            });
            return;
        }
        const rawObserved = req.query.observedHeatIndexC;
        const observedHeatIndexC = typeof rawObserved === 'string' ? Number(rawObserved) : undefined;
        const comparison = observedHeatIndexC !== undefined && Number.isFinite(observedHeatIndexC)
            ? weather_service_1.weatherService.compareToClimatology(targetDate, observedHeatIndexC)
            : null;
        res.status(200).json({
            success: true,
            data: {
                summary,
                comparison,
            },
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getClimatologySummary = getClimatologySummary;
const getClimatologyRange = async (req, res, next) => {
    try {
        const startDateParam = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
        const endDateParam = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
        if (!startDateParam || !endDateParam) {
            res.status(400).json({
                success: false,
                message: 'Both startDate and endDate query params are required (YYYY-MM-DD).',
            });
            return;
        }
        const startDate = new Date(`${startDateParam}T00:00:00Z`);
        const endDate = new Date(`${endDateParam}T00:00:00Z`);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate.getTime() > endDate.getTime()) {
            res.status(400).json({
                success: false,
                message: 'Invalid date range.',
            });
            return;
        }
        const days = weather_service_1.weatherService.getClimatologyRange(startDate, endDate);
        res.status(200).json({
            success: true,
            data: days,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getClimatologyRange = getClimatologyRange;
const getClimatologyTrend = async (_req, res, next) => {
    try {
        const trend = weather_service_1.weatherService.getClimatologyTrend();
        res.status(200).json({
            success: true,
            data: trend,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getClimatologyTrend = getClimatologyTrend;
const runScheduledSnapshot = async (req, res, next) => {
    if (!ensureSchedulerAuth(req, res)) {
        return;
    }
    try {
        const weather = await weather_service_1.weatherService.collectScheduledSnapshot();
        res.status(200).json({
            success: true,
            data: weather,
            message: 'Scheduled weather snapshot completed.',
        });
    }
    catch (error) {
        next(error);
    }
};
exports.runScheduledSnapshot = runScheduledSnapshot;
const runWeatherBackfill = async (req, res, next) => {
    if (!ensureSchedulerAuth(req, res)) {
        return;
    }
    try {
        const rawDays = Number(req.body?.days ?? req.query.days ?? 3);
        const days = Number.isFinite(rawDays) ? Math.min(7, Math.max(1, Math.floor(rawDays))) : 3;
        const rawInterval = Number(req.body?.intervalHours ?? req.query.intervalHours ?? 3);
        const intervalHours = Number.isFinite(rawInterval)
            ? Math.min(24, Math.max(1, Math.floor(rawInterval)))
            : 3;
        const result = await weather_service_1.weatherService.backfillRecentDays(days, undefined, undefined, intervalHours);
        res.status(200).json({
            success: true,
            data: result,
            message: result.inserted > 0
                ? 'Historical weather backfill completed.'
                : 'Backfill ran but no historical rows were inserted. Check API access and token.',
        });
    }
    catch (error) {
        next(error);
    }
};
exports.runWeatherBackfill = runWeatherBackfill;
//# sourceMappingURL=weatherController.js.map