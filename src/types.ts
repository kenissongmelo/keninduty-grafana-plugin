export interface Person {
  id: string;
  name: string;
  phone: string;
  language: string;
}

export interface Team {
  name: string;
  members: string[];
  rotationHours: number;
  rotationStart: string;
  maxAttempts: number;
  retrySeconds: number;
}

export interface Config {
  version: number;
  people: Person[] | null;
  teams: Team[] | null;
  shifts?: Shift[] | null;
  rules?: AlertRule[] | null;
}

/** A configuration with every list present. */
export interface FullConfig {
  version: number;
  people: Person[];
  teams: Team[];
  shifts: Shift[];
  rules: AlertRule[];
}

export const full = (c: Config): FullConfig => ({
  version: c.version,
  people: c.people ?? [],
  teams: c.teams ?? [],
  shifts: c.shifts ?? [],
  rules: c.rules ?? [],
});

export interface Incident {
  id: string;
  team: string;
  state: string;
  reason?: string;
  attempts: number;
  createdAt: string;
  alerts: Array<{ name: string; summary: string; severity: string; source: string; status: string }>;
  events: Array<{ at: string; text: string }>;
  calls?: Array<{ at: string; person: string; result: string }>;
}

export interface Status {
  dryRun: boolean;
  twilioConfigured: boolean;
  voiceProvider: string;
  pressOne: boolean;
  sources: string[];
  hmac: boolean;
}

export const LANGUAGES = ['pt-BR', 'en-US', 'es-ES'];

export interface History {
  total: number;
  items: Incident[];
  stats: { open: number; answered: number; problems: number; secondsToAnswer: number };
  perDay: Array<{ day: string; count: number }>;
  teams: string[];
  sources: string[];
  severities: string[];
}

export type ShiftKind = 'oncall' | 'absence' | 'nocoverage';

export interface Shift {
  id: string;
  kind: ShiftKind;
  team: string;
  personId: string;
  order: number;
  start: string;
  end: string;
  note?: string;
}

export interface ScheduleDay {
  day: string;
  segments: Array<{ from: string; to: string; chain: string[]; source: 'rotation' | 'schedule' | 'uncovered' }>;
}

export interface AlertRule {
  alert: string;
  severity: string;
  team: string;
  call: boolean;
}

export interface SeenAlert {
  alert: string;
  team: string;
  severity: string;
  count: number;
  lastAt: string;
}

export interface Activations {
  calls: Array<{ at: string; person: string; team: string; alert: string; result: string; incident: string }>;
  people: Array<{ person: string; calls: number; answered: number }>;
  alerts: SeenAlert[];
}
