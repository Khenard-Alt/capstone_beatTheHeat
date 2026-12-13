import type { StudentHealthIncident } from '../types';
import { apiClient } from './api';
import type { ApiEnvelope } from './api';

export interface IncidentRecord {
  id: string;
  schoolId?: string | null;
  reporterId?: string | null;
  reporterName?: string | null;
  reporterRole?: string | null;
  studentId?: string | null;
  studentName: string;
  gradeLevel?: string | null;
  section?: string | null;
  parentName?: string | null;
  parentEmail?: string | null;
  incidentType: StudentHealthIncident['incidentType'];
  description?: string | null;
  severity?: StudentHealthIncident['severity'] | null;
  symptoms?: string[];
  heatIndex?: number | null;
  temperature?: number | null;
  timestamp: string;
  actionTaken?: string | null;
  aiSuggestion?: string | null;
  reportedBy?: string | null;
  status: StudentHealthIncident['status'] | string;
  resolvedAt?: string | null;
}

export interface IncidentHistoryRecord extends IncidentRecord {
  originalIncidentId: string;
  resolvedBy?: string | null;
  resolvedByName?: string | null;
  resolutionNotes?: string | null;
}

export const fetchIncidents = async (limit = 20, offset = 0, parentId?: string): Promise<IncidentRecord[]> => {
  const { data } = await apiClient.get<ApiEnvelope<IncidentRecord[]>>('/api/incidents', {
    params: { limit, offset, parentId },
  });
  return data.data ?? [];
};

export const createIncident = async (payload: { schoolId?: string; reporterId?: string; studentId?: string; type: string; description: string; actionTaken?: string; heatIndex?: number }) => {
  // The backend saves the incident first, then awaits a full AI advisory
  // ensemble (local model + Gemini, same path health-advisory uses - see
  // healthAdvisory.service.ts) before responding, which can legitimately take
  // up to ~50s. The default 15s apiClient timeout would abort while the
  // incident was already safely saved, showing a false failure to the user.
  const { data } = await apiClient.post<ApiEnvelope<any>>('/api/incidents', payload, { timeout: 50000 });
  return data.data;
};

export const fetchIncidentHistory = async (limit = 20, offset = 0): Promise<IncidentHistoryRecord[]> => {
  const { data } = await apiClient.get<ApiEnvelope<IncidentHistoryRecord[]>>('/api/incidents/history', {
    params: { limit, offset },
  });
  return data.data ?? [];
};
