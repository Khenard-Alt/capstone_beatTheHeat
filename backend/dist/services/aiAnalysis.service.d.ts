import { AdvisoryInput, AdvisoryResult } from '../types';
declare class AIAnalysisService {
    private knowledgeCache;
    private geminiDisabledUntil;
    private maybeAttachSingle;
    private isGeminiTemporarilyDisabled;
    private disableGeminiTemporarily;
    private buildProjectFailAdvisory;
    generateScopedAdvisory(input: AdvisoryInput): Promise<AdvisoryResult>;
    generatePythonOnlyAdvisory(input: AdvisoryInput): Promise<AdvisoryResult>;
    private requestGeminiContent;
    private logAdvisoryAudit;
    private estimateCostUsd;
    private generateEnsembleAdvisory;
    private generateGeminiAdvisory;
    private mergeAdvisoryResults;
    private mergeScopeNotes;
    private mergeStringLists;
    private mergeHealthDetails;
    private pickHigherRiskLevel;
    private pickHigherTriage;
    private generatePythonAdvisory;
    private resolvePythonModelPaths;
    private resolvePythonExecutable;
    private pickExistingPath;
    private pathExists;
    private systemPrompt;
    private roleContext;
    private applyAudienceGuidance;
    private applyAudiencePresentation;
    private getVariationSeed;
    private buildVariationHint;
    private applyVariation;
    private varyText;
    private rotateList;
    private getVariationSuffix;
    private applySafetyRules;
    private buildKnowledgeContext;
    private getKnowledgeCache;
    private readTextFileSafe;
    private extractRelevantNotes;
    private classifyScope;
    private buildPolicyKnowledgeBlock;
    private detectConversationIntent;
    private buildScenarioTemplateAdvisory;
    private getScenarioTemplate;
    /** Picks up an explicit YYYY-MM-DD date in the query, if present; otherwise null. */
    private extractDateFromQuery;
    private monthName;
    /**
     * Honest-scope answer for "when will El Niño happen" type questions.
     * Important distinction: El Niño/La Niña declarations come from ENSO
     * monitoring (PAGASA/NOAA, based on ocean sea-surface temperature), not
     * from this project's dataset (school-local temperature/humidity only,
     * no ocean data). This system cannot forecast the next El Niño - it only
     * has a historical reference to part of the 2023-2024 Super El Niño
     * inside its training data (the NASA POWER CSV starts 2024-01-01, so it
     * only captures that episode's tail end, not the full 2023-2024 event).
     */
    private buildElNinoAdvisory;
    private buildClimateHistoryAdvisory;
    /**
     * Diffs each forecast day against the historical climatology average for
     * that same calendar date, and summarizes how the upcoming week compares
     * to normal. Skipped for days the climatology table has no entry for
     * (shouldn't happen - the table covers all 366 days - but defensive).
     */
    private buildForecastHistoricalDiffNote;
    private buildForecastAdvisory;
    private buildScopeRefusalAdvisory;
    private getScopeRefusalTemplate;
    private applyQueryPolicy;
    private isSuspensionQuery;
    private getLocalizedSummary;
    private getLocalizedRationale;
    private getLocalizedScopeRedirect;
    private getSuspensionGuidance;
    private getAuthorityNote;
    private getSuspensionActionPrefix;
    private getAnnouncementTip;
    private getSuspensionScopeNote;
    private getSuspensionRationale;
    private scopeUserQuery;
    private detectLanguageStyle;
    private parseAdvisory;
    private fillHealthDefaults;
    private buildNormalizedAdvisoryFromText;
    private extractJsonStringField;
    private tryParseAdvisoryPayload;
    private normalizeModelText;
    private cleanModelNarrative;
    private extractJsonObject;
    private enforceOutputScope;
    private buildFallbackAdvisory;
    private safeScopeRedirect;
    private normalizeConfidence;
    private toNumber;
}
export declare const aiAnalysisService: AIAnalysisService;
export {};
//# sourceMappingURL=aiAnalysis.service.d.ts.map