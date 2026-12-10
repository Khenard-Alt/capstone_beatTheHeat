import { Router } from 'express';
import {
	getCurrentWeather,
	getWeatherForecast,
	getClimatologySummary,
	getClimatologyRange,
	getClimatologyTrend,
	runScheduledSnapshot,
	runWeatherBackfill,
} from '../controllers/weatherController';

const router = Router();

router.get('/current', getCurrentWeather);
router.get('/forecast', getWeatherForecast);
router.get('/climatology', getClimatologySummary);
router.get('/climatology/range', getClimatologyRange);
router.get('/climatology/trend', getClimatologyTrend);
router.post('/scheduled/snapshot', runScheduledSnapshot);
router.post('/scheduled/backfill', runWeatherBackfill);

export default router;
