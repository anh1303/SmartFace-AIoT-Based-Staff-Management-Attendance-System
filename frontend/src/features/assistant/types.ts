type AssistantCitationKind =
  | 'policy'
  | 'attendance'
  | 'attendance_scope'
  | 'payroll'
  | 'payroll_scope'
  | 'schedule'
  | 'schedule_scope'
  | 'dashboard'
  | 'employees'
  | 'profile'
  | 'reports'
  | 'devices'
  | 'navigation'
  | 'biometrics'
  | 'approvals';

export interface AssistantCitation {
  id: string;
  kind: AssistantCitationKind;
  label: string;
  targetPath: string;
  version?: string;
  period?: string;
  subject?: string;
}

interface AssistantTokenUsage {
  inputTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  thoughtTokens: number;
  toolUseTokens: number;
  totalTokens: number;
}

export interface AssistantHistoryItem {
  role: 'user' | 'assistant';
  text: string;
  listContext?: AssistantListContext;
}

interface AssistantListContext {
  kind: 'payroll' | 'attendance' | 'schedule' | 'employees';
  from: string;
  to: string;
  page: number;
  self: boolean;
  expanded?: boolean;
  attendanceMetric?: 'hours' | 'late' | 'early' | 'punctuality';
}

interface AssistantAnswerContext {
  time?: string;
  scope: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  listContext?: AssistantListContext;
  excludeFromHistory?: boolean;
  context?: AssistantAnswerContext[];
  citations?: AssistantCitation[];
  isError?: boolean;
  stopped?: boolean;
  failedTurn?: { userMessageId: string; prompt: string };
}

export interface AssistantChatResponse {
  reply: string;
  listContext?: AssistantListContext;
  excludeFromHistory?: boolean;
  context?: AssistantAnswerContext[];
  citations: AssistantCitation[];
  toolsUsed: string[];
  model: string;
  usage?: AssistantTokenUsage;
}
