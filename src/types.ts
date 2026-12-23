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
}

export interface Incident {
  id: string;
  team: string;
  state: string;
  reason?: string;
  attempts: number;
  createdAt: string;
  alerts: Array<{ name: string; summary: string; severity: string; source: string; status: string }>;
  events: Array<{ at: string; text: string }>;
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
