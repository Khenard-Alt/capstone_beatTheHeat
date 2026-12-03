import { WeatherForecastDay, WeatherSnapshot } from '../types';
interface WeatherBackfillFailure {
    dayOffset: number;
    reason: string;
}
export interface WeatherBackfillResult {
    requestedDays: number;
    intervalHours: number;
    inserted: number;
    mode: 'onecall-timemachine' | 'current-api-no-key';
    failures: WeatherBackfillFailure[];
    snapshots: WeatherSnapshot[];
}
export interface WeatherForecastResult {
    requestedDays: number;
    mode: 'onecall-daily' | 'five-day-forecast' | 'local-climate-estimate';
    location: string;
    days: WeatherForecastDay[];
    notes: string[];
}
declare class WeatherService {
    private readonly schoolLocationName;
    private currentWeatherCache;
    private forecastCache;
    collectScheduledSnapshot(lat?: number, lon?: number): Promise<WeatherSnapshot>;
    backfillRecentDays(days: number, lat?: number, lon?: number, intervalHours?: number): Promise<WeatherBackfillResult>;
    getCurrentWeather(lat?: number, lon?: number): Promise<WeatherSnapshot>;
    getForecastOutlook(days?: number, lat?: number, lon?: number): Promise<WeatherForecastResult>;
    /**
     * Builds a forecast purely from the precomputed NASA POWER climatology
     * table (no network call) - a historical "what this day usually looks
     * like" estimate, not a real forecast. Used when OpenWeatherMap is
     * unavailable, so the feature degrades to a labeled estimate instead of
     * failing outright.
     */
    private buildLocalClimateForecast;
    private fetchHistoricalSnapshots;
    private tryFetchOneCallForecast;
    private fetchFiveDayForecast;
    private toDailyForecastDay;
    private toFiveDayForecastDay;
    private toHistoricalSnapshot;
    private persistSnapshot;
    private toSnapshot;
    private getFallbackWeather;
    private calculateHeatIndexC;
    private getHeatLevel;
    private toErrorMessage;
}
export declare const weatherService: WeatherService;
export {};
//# sourceMappingURL=weather.service.d.ts.map