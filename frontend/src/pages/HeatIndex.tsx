import React, { useState, useEffect } from 'react';
import { Card } from '../components/Card';
import { Chart } from '../components/Chart';
import { Button } from '../components/Button';
import { formatDateTimeCompact, formatDateTimeGlobal } from '../utils/formatters';
import { getHeatLevel, getHeatLabel } from '../utils/helpers';
import { CHART_COLORS } from '../utils/constants';
import { apiClient } from '../services/api';
import type { HeatLevel } from '../types';
import highTempIcon from '../assets/dashboard/hightemperate.svg';
import moderateTempIcon from '../assets/dashboard/moderateTemperature.svg';
import normalTempIcon from '../assets/dashboard/normalTemperature.svg';
import todayAverageIcon from '../assets/admin/todayAverage.svg';
import '../styles/heatIndex.css';

const HEAT_LEVEL_ICONS: Record<HeatLevel, string> = {
  normal: normalTempIcon,
  caution: moderateTempIcon,
  'extreme-caution': moderateTempIcon,
  danger: highTempIcon,
  'extreme-danger': highTempIcon,
};

interface HeatIndexData {
  time: string;
  displayTime: string;
  fullTime: string;
  avgTemp: number;
  avgHumidity: number;
  avgHeatIndex: number;
  minHeatIndex?: number;
  maxHeatIndex?: number;
  climatologyHeatIndex?: number;
}

interface ClimatologyTrendMonth {
  month: number;
  avgMaxTempC: number;
  avgHumidityPercent: number;
  heatIndexC: number;
  heatLevel: HeatLevel;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const HeatIndex: React.FC = () => {
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  // A custom [startDate, endDate] range takes over from the relative
  // daily/weekly/monthly window above when both dates are set — lets staff
  // look up a specific month, week, or stretch of days/years instead of only
  // "the last N days from now".
  const [useCustomRange, setUseCustomRange] = useState(false);
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [data, setData] = useState<HeatIndexData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentStats, setCurrentStats] = useState({
    heatIndex: 0,
    max: 0,
    min: 0,
    avg: 0,
  });

  interface ForecastDay {
    date: string;
    heatIndexC: number;
    source: string;
  }
  const [forecastDays, setForecastDays] = useState<ForecastDay[]>([]);
  const [forecastMode, setForecastMode] = useState<string | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);

  // Historical climate trend (hottest/coolest month) - same 2024-2026 NASA
  // POWER dataset that backs the forecast's local-climate-estimate fallback.
  // Fetched once on mount, independent of the history filters.
  const [trendMonths, setTrendMonths] = useState<ClimatologyTrendMonth[]>([]);
  const [hottestMonth, setHottestMonth] = useState<ClimatologyTrendMonth | null>(null);
  const [coolestMonth, setCoolestMonth] = useState<ClimatologyTrendMonth | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);

  useEffect(() => {
    const fetchTrend = async () => {
      try {
        setTrendLoading(true);
        const response = await apiClient.get('/api/weather/climatology/trend');
        if (response.data?.success && response.data?.data) {
          setTrendMonths(response.data.data.months ?? []);
          setHottestMonth(response.data.data.hottestMonth ?? null);
          setCoolestMonth(response.data.data.coolestMonth ?? null);
        }
      } catch (err) {
        console.error('Failed to fetch climate trend:', err);
      } finally {
        setTrendLoading(false);
      }
    };

    fetchTrend();
  }, []);

  // Independent of the history filters above - this is "what's coming", not
  // "what already happened", so it doesn't need to react to viewMode/custom
  // range changes. Fetched once on mount.
  useEffect(() => {
    const fetchForecast = async () => {
      try {
        setForecastLoading(true);
        const response = await apiClient.get('/api/weather/forecast', { params: { days: 7 } });
        if (response.data?.success && response.data?.data) {
          setForecastDays(response.data.data.days ?? []);
          setForecastMode(response.data.data.mode ?? null);
        }
      } catch (err) {
        console.error('Failed to fetch forecast outlook:', err);
      } finally {
        setForecastLoading(false);
      }
    };

    fetchForecast();
  }, []);

  const isCustomRangeReady = useCustomRange && !!customStartDate && !!customEndDate;

  useEffect(() => {
    // Waiting for the user to finish picking both ends of a custom range —
    // nothing to fetch yet, don't hit the API with a half-picked range, and
    // don't leave the previous view's chart up looking current.
    if (useCustomRange && !isCustomRangeReady) {
      setData([]);
      setCurrentStats({ heatIndex: 0, max: 0, min: 0, avg: 0 });
      return;
    }

    const fetchHeatIndexHistory = async () => {
      try {
        setLoading(true);
        const response = await apiClient.get('/api/heat-index/history', {
          params: isCustomRangeReady
            ? { startDate: customStartDate, endDate: customEndDate }
            : {
                period: viewMode,
                limit: viewMode === 'daily' ? 24 : (viewMode === 'weekly' ? 7 : 30),
              },
        });

        if (response.data.success && response.data.data) {
          const historyData = response.data.data as HeatIndexData[];
          const formattedHistory = historyData.map((point) => ({
            ...point,
            displayTime: formatDateTimeCompact(point.time),
            fullTime: formatDateTimeGlobal(point.time),
          }));

          // Overlay the historical climatology average onto the custom-range
          // chart so an unusually hot/cool stretch is visually obvious - only
          // meaningful for a custom range, since daily/weekly/monthly points
          // aren't reliably one-per-calendar-day.
          if (isCustomRangeReady) {
            try {
              const climatologyResponse = await apiClient.get('/api/weather/climatology/range', {
                params: { startDate: customStartDate, endDate: customEndDate },
              });
              const climatologyByDate = new Map<string, number>(
                (climatologyResponse.data?.data ?? []).map((entry: { date: string; heatIndexC: number }) => [entry.date, entry.heatIndexC])
              );
              formattedHistory.forEach((point) => {
                const climatologyValue = climatologyByDate.get(point.time);
                if (climatologyValue !== undefined) {
                  point.climatologyHeatIndex = climatologyValue;
                }
              });
            } catch (climatologyErr) {
              console.error('Failed to fetch climatology overlay:', climatologyErr);
            }
          }

          setData(formattedHistory);

          // Calculate current stats
          if (formattedHistory.length > 0) {
            const latest = formattedHistory[formattedHistory.length - 1];
            const allHeatIndexes = formattedHistory.map(d => d.avgHeatIndex);
            
            // Defensive checks for empty arrays
            const validIndexes = allHeatIndexes.filter(h => typeof h === 'number' && !isNaN(h));
            
            setCurrentStats({
              heatIndex: Math.round(latest.avgHeatIndex * 10) / 10,
              max: validIndexes.length > 0 ? Math.round(Math.max(...validIndexes) * 10) / 10 : 0,
              min: validIndexes.length > 0 ? Math.round(Math.min(...validIndexes) * 10) / 10 : 0,
              avg: validIndexes.length > 0 
                ? Math.round((validIndexes.reduce((a, b) => a + b, 0) / validIndexes.length) * 10) / 10
                : 0,
            });
          } else {
            // Reset stats if no data
            setCurrentStats({ heatIndex: 0, max: 0, min: 0, avg: 0 });
          }

          setError(null);
        }
      } catch (err) {
        console.error('Failed to fetch heat index history:', err);
        setError('Failed to load heat index data');
        setData([]);
      } finally {
        setLoading(false);
      }
    };

    fetchHeatIndexHistory();
  }, [viewMode, isCustomRangeReady, customStartDate, customEndDate]);

  const currentLevel = getHeatLevel(currentStats.heatIndex);
  const xKey = 'displayTime';
  const getFullTimestamp = (label: string): string => {
    return data.find((point) => point.displayTime === label)?.fullTime ?? label;
  };

  return (
    <div className="heat-index-page">
      <div className="page-header">
        <h1>Heat Index Monitor</h1>
        <p>Real-time and historical heat index data</p>
      </div>

      {error && (
        <div className="error-alert">
          {error}
        </div>
      )}

      <div className="heat-index-stats">
        <Card className="stat-card stat-card-heat" data-heat-level={currentLevel}>
          <div className="stat-content">
            <div className="stat-icon" data-heat-level={currentLevel}>
              <img src={HEAT_LEVEL_ICONS[currentLevel] || normalTempIcon} alt={`${getHeatLabel(currentLevel)} heat index`} />
            </div>
            <div className="stat-info">
              <div className="stat-value" data-heat-level={currentLevel}>
                {currentStats.heatIndex}°C
              </div>
              <div className="stat-label">Current Heat Index</div>
              <div className="stat-badge" data-heat-level={currentLevel}>
                {getHeatLabel(currentLevel)}
              </div>
            </div>
          </div>
        </Card>

        <Card className="stat-card">
          <div className="stat-content">
            <div className="stat-icon">🔺</div>
            <div className="stat-info">
              <div className="stat-value">{currentStats.max}°C</div>
              <div className="stat-label">{viewMode === 'daily' ? "Today's" : "Period's"} Maximum</div>
            </div>
          </div>
        </Card>

        <Card className="stat-card">
          <div className="stat-content">
            <div className="stat-icon">🔻</div>
            <div className="stat-info">
              <div className="stat-value">{currentStats.min}°C</div>
              <div className="stat-label">{viewMode === 'daily' ? "Today's" : "Period's"} Minimum</div>
            </div>
          </div>
        </Card>

        <Card className="stat-card">
          <div className="stat-content">
            <div className="stat-icon">
              <img src={todayAverageIcon} alt="Average heat index" />
            </div>
            <div className="stat-info">
              <div className="stat-value">{currentStats.avg}°C</div>
              <div className="stat-label">{viewMode === 'daily' ? "Today's" : "Period's"} Average</div>
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Heat Index Trends"
        actions={
          <div className="view-mode-buttons">
            <Button
              size="small"
              variant={!useCustomRange && viewMode === 'daily' ? 'primary' : 'outline'}
              onClick={() => { setUseCustomRange(false); setViewMode('daily'); }}
            >
              Daily
            </Button>
            <Button
              size="small"
              variant={!useCustomRange && viewMode === 'weekly' ? 'primary' : 'outline'}
              onClick={() => { setUseCustomRange(false); setViewMode('weekly'); }}
            >
              Weekly
            </Button>
            <Button
              size="small"
              variant={!useCustomRange && viewMode === 'monthly' ? 'primary' : 'outline'}
              onClick={() => { setUseCustomRange(false); setViewMode('monthly'); }}
            >
              Monthly
            </Button>
            <Button
              size="small"
              variant={useCustomRange ? 'primary' : 'outline'}
              onClick={() => setUseCustomRange(true)}
            >
              Custom
            </Button>
            {useCustomRange && (
              <div className="custom-range-picker">
                <input
                  type="date"
                  aria-label="Start date"
                  value={customStartDate}
                  max={customEndDate || undefined}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                />
                <span>to</span>
                <input
                  type="date"
                  aria-label="End date"
                  value={customEndDate}
                  min={customStartDate || undefined}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                />
              </div>
            )}
          </div>
        }
      >
        {loading && <div className="loading-state">Loading data...</div>}
        {!loading && data.length > 0 && (
          <Chart
            data={data}
            type="area"
            dataKeys={[
              {
                key: 'avgHeatIndex',
                name: 'Heat Index (°C)',
                color: CHART_COLORS.heatIndex,
              },
              ...(useCustomRange && data.some((point) => point.climatologyHeatIndex !== undefined)
                ? [
                    {
                      key: 'climatologyHeatIndex',
                      name: 'Historical Average (2024-2026)',
                      color: CHART_COLORS.humidity,
                    },
                  ]
                : []),
            ]}
            xAxisKey={xKey}
            xAxisAngle={-12}
            xAxisHeight={72}
            tooltipLabelFormatter={getFullTimestamp}
            height={350}
          />
        )}
        {!loading && data.length === 0 && (
          <div className="empty-state">No data available for this period</div>
        )}
      </Card>

      <div className="heat-index-charts">
        <Card title="Temperature & Humidity">
          {loading && <div className="loading-state">Loading...</div>}
          {!loading && data.length > 0 && (
            <Chart
              data={data}
              type="line"
              dataKeys={[
                {
                  key: 'avgTemp',
                  name: 'Temperature (°C)',
                  color: CHART_COLORS.temperature,
                },
                {
                  key: 'avgHumidity',
                  name: 'Humidity (%)',
                  color: CHART_COLORS.humidity,
                },
              ]}
              xAxisKey={xKey}
              xAxisAngle={-12}
              xAxisHeight={72}
              tooltipLabelFormatter={getFullTimestamp}
              height={300}
            />
          )}
        </Card>

        <Card title="Heat Index Comparison">
          {loading && <div className="loading-state">Loading...</div>}
          {!loading && data.length > 0 && (
            <Chart
              data={data}
              type="bar"
              dataKeys={[
                {
                  key: 'avgHeatIndex',
                  name: 'Heat Index (°C)',
                  color: CHART_COLORS.heatIndex,
                },
              ]}
              xAxisKey={xKey}
              xAxisAngle={-12}
              xAxisHeight={72}
              tooltipLabelFormatter={getFullTimestamp}
              height={300}
            />
          )}
        </Card>
      </div>

      <Card title="7-Day Forecast Outlook">
        {forecastMode === 'local-climate-estimate' && (
          <div className="forecast-estimate-note">
            Live forecast data is currently unavailable. Showing a historical
            seasonal estimate based on climate data for this location, not a
            live forecast.
          </div>
        )}
        {forecastLoading && <div className="loading-state">Loading...</div>}
        {!forecastLoading && forecastDays.length > 0 && (
          <Chart
            data={forecastDays.map((day) => ({
              ...day,
              displayDate: formatDateTimeCompact(day.date),
            }))}
            type="line"
            dataKeys={[
              {
                key: 'heatIndexC',
                name: 'Forecast Heat Index (°C)',
                color: CHART_COLORS.heatIndex,
              },
            ]}
            xAxisKey="displayDate"
            xAxisAngle={-12}
            xAxisHeight={72}
            height={260}
          />
        )}
        {!forecastLoading && forecastDays.length === 0 && (
          <div className="empty-state">Forecast data is unavailable right now.</div>
        )}
      </Card>

      <Card title="Historical Climate Trend (2024-2026)">
        {trendLoading && <div className="loading-state">Loading...</div>}
        {!trendLoading && hottestMonth && coolestMonth && (
          <>
            <div className="climate-trend-summary">
              <div className="climate-trend-item" data-heat-level={hottestMonth.heatLevel}>
                <div className="climate-trend-label">Hottest month on average</div>
                <div className="climate-trend-value">{MONTH_NAMES[hottestMonth.month - 1]}</div>
                <div className="climate-trend-detail">{hottestMonth.heatIndexC}°C avg heat index</div>
              </div>
              <div className="climate-trend-item" data-heat-level={coolestMonth.heatLevel}>
                <div className="climate-trend-label">Coolest month on average</div>
                <div className="climate-trend-value">{MONTH_NAMES[coolestMonth.month - 1]}</div>
                <div className="climate-trend-detail">{coolestMonth.heatIndexC}°C avg heat index</div>
              </div>
            </div>
            <Chart
              data={trendMonths.map((month) => ({ ...month, monthLabel: MONTH_NAMES[month.month - 1].slice(0, 3) }))}
              type="bar"
              dataKeys={[
                {
                  key: 'heatIndexC',
                  name: 'Avg Heat Index (°C)',
                  color: CHART_COLORS.heatIndex,
                },
              ]}
              xAxisKey="monthLabel"
              height={260}
            />
          </>
        )}
        {!trendLoading && (!hottestMonth || !coolestMonth) && (
          <div className="empty-state">Historical climate trend is unavailable right now.</div>
        )}
      </Card>
    </div>
  );
};
