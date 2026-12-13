import path from 'path';
import { existsSync } from 'fs';

const defaultPythonExecutable = (): string => {
	const executable = process.platform === 'win32' ? 'python.exe' : 'python';
	const binDirectory = process.platform === 'win32' ? 'Scripts' : 'bin';
	const environmentCandidates = [process.cwd(), path.resolve(process.cwd(), '..')];

	for (const environmentRoot of environmentCandidates) {
		const executablePath = path.resolve(environmentRoot, '.venv', binDirectory, executable);
		if (existsSync(executablePath)) {
			return executablePath;
		}
	}

	return executable;
};

export const env = {
	get nodeEnv(): string {
		return process.env.NODE_ENV ?? 'development';
	},
	get port(): number {
		return Number(process.env.PORT ?? 5000);
	},
	// CORS_ORIGIN accepts a comma-separated list (e.g. the production domain/IP
	// plus a localhost dev origin) so one deployment can serve both without
	// code changes - see src/index.ts for how this list is applied.
	get corsOrigins(): string[] {
		const raw = process.env.CORS_ORIGIN ?? 'http://localhost:5173';
		return raw.split(',').map((origin) => origin.trim()).filter(Boolean);
	},
	get openWeatherApiKey(): string {
		return process.env.OPENWEATHER_API_KEY ?? '';
	},
	get googleGeminiApiKey(): string {
		return process.env.GOOGLE_GEMINI_API_KEY ?? '';
	},
	get schoolLat(): number {
		return Number(process.env.SCHOOL_LAT ?? 14.575);
	},
	get schoolLon(): number {
		return Number(process.env.SCHOOL_LON ?? 121.025);
	},
	get schoolLocationName(): string {
		return process.env.SCHOOL_LOCATION_NAME ?? 'Brgy Mayamot, Antipolo City';
	},
	get weatherSchedulerToken(): string {
		return process.env.WEATHER_SCHEDULER_TOKEN ?? '';
	},
	get smsProvider(): 'android-heartbeat' | 'twilio' {
		const raw = (process.env.SMS_PROVIDER ?? 'android-heartbeat').toLowerCase();
		return raw === 'twilio' ? 'twilio' : 'android-heartbeat';
	},
	get androidSmsGatewayUrl(): string {
		return process.env.ANDROID_SMS_GATEWAY_URL ?? '';
	},
	get androidSmsGatewayApiKey(): string {
		return process.env.ANDROID_SMS_GATEWAY_API_KEY ?? '';
	},
	get androidSmsGatewayUsername(): string {
		return process.env.ANDROID_SMS_GATEWAY_USERNAME ?? '';
	},
	get androidSmsGatewayPassword(): string {
		return process.env.ANDROID_SMS_GATEWAY_PASSWORD ?? '';
	},
	get androidSmsHeartbeatUrl(): string {
		return process.env.ANDROID_SMS_HEARTBEAT_URL ?? '';
	},
	get androidSmsHeartbeatTimeoutMs(): number {
		return Number(process.env.ANDROID_SMS_HEARTBEAT_TIMEOUT_MS ?? 5000);
	},
	get twilioAccountSid(): string {
		return process.env.TWILIO_ACCOUNT_SID ?? '';
	},
	get twilioAuthToken(): string {
		return process.env.TWILIO_AUTH_TOKEN ?? '';
	},
	get twilioPhoneNumber(): string {
		return process.env.TWILIO_PHONE_NUMBER ?? '';
	},
	get heatAlertNotifyLevels(): string[] {
		const raw = process.env.HEAT_ALERT_NOTIFY_LEVELS ?? 'danger,extreme-danger';
		return raw
			.split(',')
			.map((value) => value.trim().toLowerCase())
			.filter(Boolean);
	},
	get heatAlertCooldownMinutes(): number {
		return Number(process.env.HEAT_ALERT_COOLDOWN_MINUTES ?? 60);
	},
	get heatAlertEmailEnabled(): boolean {
		return (process.env.HEAT_ALERT_EMAIL_ENABLED ?? 'true').toLowerCase() !== 'false';
	},
	get heatAlertSmsEnabled(): boolean {
		return (process.env.HEAT_ALERT_SMS_ENABLED ?? 'false').toLowerCase() === 'true';
	},
	get aiModelProvider(): 'gemini' | 'python' | 'fallback' {
		// Default is 'python': the locally-trained, climate-data-backed model is
		// the system's standalone advisory source and should win ties in the
		// ensemble merge (see aiAnalysis.service.ts: mergeAdvisoryResults).
		// Gemini still runs alongside it and contributes content when reachable,
		// but the system must not depend on it being available — see Phase 2a
		// in backend/docs/dataset/PLAN_climate_data_integration.md.
		const raw = (process.env.AI_MODEL_PROVIDER ?? 'python').toLowerCase();
		if (raw === 'gemini' || raw === 'fallback') {
			return raw;
		}
		return 'python';
	},
	get pythonExecutable(): string {
		const configuredExecutable = process.env.PYTHON_EXECUTABLE?.trim();
		return configuredExecutable && existsSync(configuredExecutable)
			? configuredExecutable
			: defaultPythonExecutable();
	},
	get pythonModelDir(): string {
		return (
			process.env.PYTHON_MODEL_DIR ??
			path.resolve(process.cwd(), 'backend', 'components', 'AIModel', 'python', 'model')
		);
	},
	get pythonScriptPath(): string {
		return (
			process.env.PYTHON_AI_SCRIPT ??
			path.resolve(process.cwd(), 'backend', 'components', 'AIModel', 'python', 'ai.py')
		);
	},
};

export const hasWeatherApiKey = (): boolean => env.openWeatherApiKey.trim().length > 0;

export const hasGeminiApiKey = (): boolean => env.googleGeminiApiKey.trim().length > 0;

export const hasWeatherSchedulerToken = (): boolean => env.weatherSchedulerToken.trim().length > 0;

export const hasAndroidSmsGatewayConfig = (): boolean =>
	env.androidSmsGatewayUrl.trim().length > 0 && env.androidSmsHeartbeatUrl.trim().length > 0;

export const hasTwilioConfig = (): boolean =>
	env.twilioAccountSid.trim().length > 0 &&
	env.twilioAuthToken.trim().length > 0 &&
	env.twilioPhoneNumber.trim().length > 0;
