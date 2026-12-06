# Kafka event layer (Milestone 2) - setup, demo and honest status

## What it is
```
Browser (Board) --writes--> Supabase (RLS)
      task / sprint change  --trigger-->  outbox_events   (same DB transaction, so no event is lost)
kafka-service/relay    : outbox_events --> Kafka topics  task-events, sprint-events   (Docker Kafka)
kafka-service/consumer : Kafka --> kafka_apply_event()  --> processed_events (idempotency),
                                   sprint_activity_log, sprint_analytics, sprint_daily_snapshots
Kafka tab in the app   : reads those tables (outbox, processed events, analytics) every 3 s
```
- Events are published only by the server-side relay. The browser never talks to Kafka and never sees Kafka or service keys.
- Event types: TASK_CREATED, TASK_UPDATED, TASK_STATUS_CHANGED, TASK_COMPLETED, TASK_DELETED, SPRINT_CREATED, SPRINT_STARTED, SPRINT_COMPLETED, SPRINT_UPDATED, SPRINT_DELETED.
- Event fields: eventId, eventType, schemaVersion, projectId, sprintId, taskId, userId, status, storyPoints, timestamp (+ taskTitle, previousStatus, previousSprintId and similar).
- The same outbox can carry the Milestone 3 CI/CD pipeline events later (a new topic such as `pipeline-events`).

## One-time setup
1. Supabase SQL editor: run `supabase/migrations/20261205120000_neuroforge_m2_stage1_core_fixes.sql`, then `supabase/migrations/20261205130000_neuroforge_m2_kafka_events.sql`.
2. `cp kafka-service/.env.example kafka-service/.env` and paste your Supabase **secret / service_role key** (Project Settings -> API Keys). Server only: it is git-ignored, never put it in the root `.env` or `src/config.js`.
3. Install Docker Desktop, then from this folder: `docker compose up -d` (Kafka + Kafka UI at http://localhost:8080).
4. Two terminals: `cd kafka-service && npm install`, then `npm run relay` and `npm run consumer`.
   (Alternative: `docker compose --profile services up -d --build`.)
5. Start the app (`npm start`) and open a project -> **Kafka** tab. Producer and consumer should show "online".

## Demo script
1. Board: create a task in an active sprint. Kafka tab: a TASK_CREATED row appears: outbox -> published `task-events pN@offset` -> consumed. Terminal logs show `published ...` (relay) and `received ...` / `analytics updated ...` (consumer). Kafka UI (localhost:8080) -> Topics -> task-events -> Messages shows the JSON.
2. Aggregates (total / to do / in progress / completed, points, progress) change on the Kafka tab, with a "Matches live tasks: in sync" badge.
3. Drag the task to Done: TASK_COMPLETED appears; completed points, progress and the burndown update.
4. Failure test: `docker compose stop kafka`, create a task -> it shows "waiting to publish" and the relay logs retries; `docker compose start kafka` -> it publishes and is consumed. Nothing is lost.
5. Duplicate test: restart the consumer; it replays from its committed offset and duplicates are ignored (`duplicate ignored` in the log).

## Tests
`cd kafka-service && npm test` runs 6 unit tests (relay ordering and failure handling, consumer idempotency, malformed messages) with mocks - no Kafka needed.

## Honest status
- Unit tests of the relay and consumer logic pass with mocked Kafka and Supabase.
- The Kafka SQL migration, Docker Compose file and the real end-to-end flow with an actual broker were **not run** in the environment where this was written. Treat them as untested until you run the steps above and see the demo work.
- Delivery is at-least-once. Duplicates are ignored by `processed_events`; if Kafka or the database is down, events wait safely in the outbox and are retried.
- Daily burndown snapshots use the UTC date of the event.
