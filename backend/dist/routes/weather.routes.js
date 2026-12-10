"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const weatherController_1 = require("../controllers/weatherController");
const router = (0, express_1.Router)();
router.get('/current', weatherController_1.getCurrentWeather);
router.get('/forecast', weatherController_1.getWeatherForecast);
router.get('/climatology', weatherController_1.getClimatologySummary);
router.get('/climatology/range', weatherController_1.getClimatologyRange);
router.get('/climatology/trend', weatherController_1.getClimatologyTrend);
router.post('/scheduled/snapshot', weatherController_1.runScheduledSnapshot);
router.post('/scheduled/backfill', weatherController_1.runWeatherBackfill);
exports.default = router;
//# sourceMappingURL=weather.routes.js.map