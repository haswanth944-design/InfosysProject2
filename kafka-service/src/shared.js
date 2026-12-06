import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Kafka, logLevel } from 'kafkajs';
import { createClient } from '@supabase/supabase-js';
import { cleanValue, keyProblem } from './keycheck.js';

// Always read kafka-service/.env, whichever folder the command is started from.
// (Docker passes the same variables through env_file, and dotenv never overrides those.)
loadEnv({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') });

const need = k => {
  const v = cleanValue(process.env[k]);
  if (!v) {
    console.error(`Missing ${k}. Copy kafka-service/.env.example to kafka-service/.env, paste the value after "${k}=", and save the file.`);
    process.exit(1);
  }
  return v;
};

export const cfg = {
  supabaseUrl: need('SUPABASE_URL').replace(/\/+$/, ''),
  serviceKey: need('SUPABASE_SERVICE_ROLE_KEY'),
  brokers: (process.env.KAFKA_BROKERS || 'localhost:29092').split(',').map(s => s.trim()),
  clientId: process.env.KAFKA_CLIENT_ID || 'neuroforge-nexus',
  groupId: process.env.KAFKA_CONSUMER_GROUP || 'nexus-analytics',
  topics: { task: process.env.TASK_TOPIC || 'task-events', sprint: process.env.SPRINT_TOPIC || 'sprint-events' },
  pollMs: Number(process.env.RELAY_POLL_MS || 1000),
  batch: Number(process.env.RELAY_BATCH || 50),
  leaseSeconds: Number(process.env.RELAY_LEASE_SECONDS || 15),
};

{
  const problem = keyProblem(cfg.serviceKey);
  if (problem) { console.error(`SUPABASE_SERVICE_ROLE_KEY is wrong: ${problem}`); process.exit(1); }
}

export const kafka = new Kafka({
  clientId: cfg.clientId,
  brokers: cfg.brokers,
  logLevel: logLevel.WARN,
  retry: { initialRetryTime: 300, retries: 8 },
});

const sb = createClient(cfg.supabaseUrl, cfg.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

export async function rpc(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function ensureTopics() {
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      waitForLeaders: true,
      topics: [cfg.topics.task, cfg.topics.sprint].map(topic => ({ topic, numPartitions: 3, replicationFactor: 1 })),
    });
  } finally {
    await admin.disconnect();
  }
}

export async function connectWithRetry(label, fn, log) {
  let delay = 1000;
  for (;;) {
    try { await fn(); return; }
    catch (e) {
      log.warn(`${label} failed: ${e.message} - retrying in ${delay} ms`);
      await sleep(delay);
      delay = Math.min(delay * 2, 15000);
    }
  }
}
