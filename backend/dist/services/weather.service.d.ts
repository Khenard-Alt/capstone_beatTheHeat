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
export interface ClimatologyDateSummary {
    date: string;
    location: string;
    avgMaxTempC: number;
    avgHumidityPercent: number;
    heatIndexC: number;
    heatLevel: WeatherSnapshot['heatLevel'];
    sampleCount: number;
}
export interface ClimatologyComparison {
    date: ClimatologyDateSummary;
    comparedToHeatIndexC: number;
    deltaC: number;
    status: 'above-normal' | 'below-normal' | 'normal';
}
export interface ClimatologyTrendMonth {
    month: number;
    avgMaxTempC: number;
    avgHumidityPercent: number;
    heatIndexC: number;
    heatLevel: WeatherSnapshot['heatLevel'];
}
export interface ClimatologyTrendSummary {
    months: ClimatologyTrendMonth[];
    hottestMonth: ClimatologyTrendMonth;
    coolestMonth: ClimatologyTrendMonth;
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
    /**
     * Seasonal "what this calendar day usually looks like" estimate, derived
     * from the same NASA POWER climatology table the forecast fallback uses.
     * Backward-looking (any date, past or future) vs. getForecastOutlook()
     * which is strictly the next N days from today.
     */
    getClimatologySummary(date: Date): ClimatologyDateSummary | null;
    /** Compares an observed/forecast heat index against the historical average for the same calendar day. */
    compareToClimatology(date: Date, observedHeatIndexC: number): ClimatologyComparison | null;
    /** Climatology summary for each calendar day in [startDate, endDate], inclusive. Capped at 400 days. */
    getClimatologyRange(startDate: Date, endDate: Date): ClimatologyDateSummary[];
    /** Which calendar months run hottest/coolest across the climatology dataset. */
    getClimatologyTrend(): ClimatologyTrendSummary;
    private calculateHeatIndexC;
    private getHeatLevel;
    private toErrorMessage;
}
export declare const weatherService: WeatherService;
export {};
//# sourceMappingURL=weather.service.d.ts.map