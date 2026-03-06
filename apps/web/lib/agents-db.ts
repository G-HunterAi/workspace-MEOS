/**
 * lib/agents-db.ts — SQLite bridge for Mission Control v5 agent data.
 * Reads from ~/.mission-control/mc.db using better-sqlite3.
 */

import Database from 'better-sqlite3';
import path from 'path';
import os from 'os';
import fs from 'fs';

const DB_PATH = path.join(os.homedir(), '.mission-control', 'mc.db');

let _db: Database.Database | null = null;

export function getAgentsDb(): Database.Database {
  if (_db) return _db;

  if (!fs.existsSync(DB_PATH)) {
    throw new Error(
      `Mission Control database not found at ${DB_PATH}. Ensure MCv5 is installed.`
    );
  }

  _db = new Database(DB_PATH, { readonly: true });
  _db.pragma('journal_mode = WAL');
  return _db;
}

export function isAgentsDbAvailable(): boolean {
  return fs.existsSync(DB_PATH);
}

// Type definitions for MCv5 tables
export interface Agent {
  id: string;
  name: string;
  role: string;
  team: string;
  specialty: string;
  status: string;
  last_heartbeat: string;
}

export interface AgentTask {
  id: string;
  title: string;
  priority: string;
  status: string;
  assigned_to: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface Decision {
  id: string;
  title: string;
  outcome: string;
  reasoning: string;
  created_at: string;
}

export interface Meeting {
  id: string;
  title: string;
  participants: string;
  scheduled_at: string;
  summary: string;
}

export interface PerformanceLog {
  agent_id: string;
  quality_score: number;
  tasks_completed: number;
  logged_at: string;
}

export interface AgentEvent {
  id: string;
  type: string;
  agent_id: string;
  payload: string;
  created_at: string;
}
