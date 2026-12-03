export interface WeatherSnapshot {
	source: 'openweathermap' | 'fallback';
	location: string;
	temperatureC: number;
	humidityPercent: number;
	condition: string;
	windSpeedMps: number;
	pressureHpa: number;
	heatIndexC: number;
	heatLevel: 'safe' | 'caution' | 'extreme-caution' | 'danger' | 'extreme-danger';
	timestamp: string;
}

export interface WeatherForecastDay {
	source: 'openweathermap' | 'fallback' | 'climate-estimate';
	location: string;
	date: string;
	temperatureC: number;
	humidityPercent: number;
	condition: string;
	windSpeedMps: number;
	pressureHpa: number;
	heatIndexC: number;
	heatLevel: 'safe' | 'caution' | 'extreme-caution' | 'danger' | 'extreme-danger';
}

export interface AdvisoryInput {
	query: string;
	weather: WeatherSnapshot;
	lang?: 'english' | 'tagalog' | 'taglish' | 'en' | 'tl';
	audienceRole?: 'teacher' | 'principal' | 'head-teacher' | 'parent' | 'admin';
	single?: boolean; // when true, request a single concise summary response
}

export interface AdvisoryResult {
	summary: string;
	riskLevel: string;
	actions: string[];
	safetyTips: string[];
	scopeNote: string;
	confidenceScore: number;
	decisionBasis: {
		heatIndexC: number;
		temperatureC: number;
		humidityPercent: number;
		heatLevel: string;
		dataSource: string;
		rationale: string[];
	};
	modelProfile: {
		mode: 'rule-grounded-ai';
		scope: 'system-only';
		audienceRole?: AdvisoryInput['audienceRole'];
	};
	// Optional single-response text when the caller requests a concise single answer
	singleResponse?: string;

	// Optional structured health-focused details to support teacher/clinic/parent actions
	healthDetails?: {
		symptoms?: string[];
		triagePriority?: 'urgent' | 'monitor' | 'low' | string;
		teacherChecklist?: string[];
		clinicActions?: string[];
		parentChecklist?: string[];
		recommendedFluidsAndVolumes?: string;
		coolingProcedures?: string[];
		whenToEscalate?: string;
		sampleAnnouncementText?: string;
	};

	// Optional free-form extra fields for playful or non-standard responses
	extra?: string[];
}
