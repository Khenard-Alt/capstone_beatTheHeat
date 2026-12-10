import { Request, Response, NextFunction } from 'express';
import { weatherService } from '../services/weather.service';
import { env, hasWeatherSchedulerToken } from '../config/environment';

const getSchedulerTokenFromRequest = (req: Request): string => {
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

const ensureSchedulerAuth = (req: Request, res: Response): boolean => {
	if (!hasWeatherSchedulerToken()) {
		res.status(503).json({
			success: false,
			message: 'WEATHER_SCHEDULER_TOKEN is not configured on the server.',
		});
		return false;
	}

	const providedToken = getSchedulerTokenFromRequest(req);
	if (!providedToken || providedToken !== env.weatherSchedulerToken) {
		res.status(401).json({
			success: false,
			message: 'Invalid or missing scheduler token.',
		});
		return false;
	}

	return true;
};

export const getCurrentWeather = async (
	_req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
	try {
		const weather = await weatherService.getCurrentWeather();

		res.status(200).json({
			success: true,
			data: weather,
		});
	} catch (error) {
		next(error);
	}
};

export const getWeatherForecast = async (
	req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
	try {
		const rawDays = Number(req.query.days ?? 7);
		const days = Number.isFinite(rawDays) ? Math.min(7, Math.max(1, Math.floor(rawDays))) : 7;
		const forecast = await weatherService.getForecastOutlook(days);

		res.status(200).json({
			success: true,
			data: forecast,
		});
	} catch (error) {
		next(error);
	}
};

export const getClimatologySummary = async (
	req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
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

		const summary = weatherService.getClimatologySummary(targetDate);
		if (!summary) {
			res.status(404).json({
				success: false,
				message: 'No climatology data available for that date.',
			});
			return;
		}

		const rawObserved = req.query.observedHeatIndexC;
		const observedHeatIndexC = typeof rawObserved === 'string' ? Number(rawObserved) : undefined;
		const comparison =
			observedHeatIndexC !== undefined && Number.isFinite(observedHeatIndexC)
				? weatherService.compareToClimatology(targetDate, observedHeatIndexC)
				: null;

		res.status(200).json({
			success: true,
			data: {
				summary,
				comparison,
			},
		});
	} catch (error) {
		next(error);
	}
};

export const getClimatologyRange = async (
	req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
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

		const days = weatherService.getClimatologyRange(startDate, endDate);

		res.status(200).json({
			success: true,
			data: days,
		});
	} catch (error) {
		next(error);
	}
};

export const getClimatologyTrend = async (
	_req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
	try {
		const trend = weatherService.getClimatologyTrend();

		res.status(200).json({
			success: true,
			data: trend,
		});
	} catch (error) {
		next(error);
	}
};

export const runScheduledSnapshot = async (
	req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
	if (!ensureSchedulerAuth(req, res)) {
		return;
	}

	try {
		const weather = await weatherService.collectScheduledSnapshot();

		res.status(200).json({
			success: true,
			data: weather,
			message: 'Scheduled weather snapshot completed.',
		});
	} catch (error) {
		next(error);
	}
};

export const runWeatherBackfill = async (
	req: Request,
	res: Response,
	next: NextFunction
): Promise<void> => {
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

		const result = await weatherService.backfillRecentDays(days, undefined, undefined, intervalHours);

		res.status(200).json({
			success: true,
			data: result,
			message:
				result.inserted > 0
					? 'Historical weather backfill completed.'
					: 'Backfill ran but no historical rows were inserted. Check API access and token.',
		});
	} catch (error) {
		next(error);
	}
};
