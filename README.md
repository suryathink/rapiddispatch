# RapidDispatch

Ambulance booking and dispatch for one city (Hyderabad). A dispatcher creates bookings, assigns the nearest suitable ambulance and moves each trip through its statuses on a live board. Patients get an SMS when an ambulance is assigned and when the trip is complete.

- **Backend:** Node.js 22, Express 5, TypeScript (strict), PostgreSQL 16 with raw SQL (`pg`, no ORM), AWS SQS
- **Frontend:** React 19 + TypeScript (Vite), SCSS modules
- **Local infrastructure:** Docker Compose (Postgres, LocalStack for SQS)

All data is made up.

## Live

| | URL |
|---|---|
| Dispatcher board | https://rapid-dispatch.suryathink.com |
| API base | https://api.rapid-dispatch.suryathink.com/api |
| Health (database, SQS, worker) | https://api.rapid-dispatch.suryathink.com/api/health |
| Active bookings | https://api.rapid-dispatch.suryathink.com/api/bookings?active=true |
| Fleet | https://api.rapid-dispatch.suryathink.com/api/ambulances |
| Daily summary | https://api.rapid-dispatch.suryathink.com/api/reports/daily-summary |
| Patient SMS (sent and on their way) | https://api.rapid-dispatch.suryathink.com/api/notifications |

The frontend is on Vercel; the API and worker run on AWS EC2 behind Caddy (HTTPS), with AWS RDS Postgres and AWS SQS. See [Deployment](#deployment-aws--vercel).

---

## Contents

1. [Run it](#run-it)
2. [Architecture](#architecture)
3. [A booking from start to finish: the end-to-end flow](#a-booking-from-start-to-finish-the-end-to-end-flow)
4. [Transactional outbox: how SMS notifications are sent](#transactional-outbox-how-sms-notifications-are-sent)
5. [Assigning an ambulance without race conditions](#assigning-an-ambulance-without-race-conditions)
6. [Creating a booking exactly once: idempotency keys](#creating-a-booking-exactly-once-idempotency-keys)
7. [Booking statuses](#booking-statuses)
8. [API](#api)
9. [Data model](#data-model)
10. [Frontend](#frontend)
11. [Tests](#tests)
12. [Design choices](#design-choices)
13. [Known gaps and next steps](#known-gaps-and-next-steps)

---

## Run it

### Everything in Docker (one command)

```bash
docker compose up --build
```

| Service | URL | What it is |
|---|---|---|
| Dispatcher board | http://localhost:5173 | React app (Vite dev server) |
| API | http://localhost:4000/api | Express API. Runs migrations and seeds 12 ambulances on start |
| Worker | (no port) | Outbox relay + SMS notification consumer |
| Postgres | localhost:5433 | Host port 5433, so it does not clash with a local Postgres on 5432 |
| LocalStack | localhost:4566 | Local SQS: queue `rapiddispatch-events` and its dead-letter queue |

Check it works: http://localhost:4000/api/health

### Run the code on your machine (faster to edit)

Postgres and LocalStack still run in Docker; the API, worker and client run with Node 22.

```bash
docker compose up -d postgres localstack

cd server
npm install
cp .env.development.example .env.development
npm run db:setup          # migrations + seed (12 ambulances)
npm run dev               # API and worker together, reload on save; Ctrl+C stops both

cd ../client
npm install
cp .env.development.example .env.development
npm run dev               # http://localhost:5173
```

### Production mode

`npm run prod` builds the server and starts the API and worker against real AWS services, reading `server/.env.production` (template: `server/.env.production.example`):

- **Database:** Amazon RDS for PostgreSQL (TLS verified with the RDS certificate bundle)
- **Queue:** Amazon SQS standard queue + dead-letter queue
- **Credentials:** on a laptop, access keys of an IAM user that may only use SQS. On EC2, no keys at all: the instance's IAM role.

In production mode the server refuses to start, and lists every problem at once, if a setting is missing or still a development value: a LocalStack endpoint, the `test` keys, only one of the two AWS keys, a localhost database, a non-AWS queue URL or a missing CORS origin.

`npm run prod` in `client/` builds the frontend and serves it at http://localhost:4173. The build calls the API URL in `client/.env.production` (the deployed API); to point a local build at your local API, put `VITE_API_URL=http://localhost:4000/api` in `client/.env.production.local`.

### Deployment (AWS + Vercel)

```mermaid
flowchart LR
    U["Dispatcher's browser"] -- "https" --> V["Vercel<br/>React build"]
    U -- "https://API_DOMAIN/api" --> C
    subgraph EC2["AWS EC2"]
        C["Caddy<br/>automatic HTTPS"] --> A["api container"]
        W["worker container"]
    end
    A --> R[("AWS RDS<br/>Postgres")]
    W --> R
    W <--> Q[["AWS SQS<br/>+ DLQ"]]
```

- **CI** (`.github/workflows/ci.yml`): every push runs typecheck, format check and all tests against a real Postgres for the server, and lint, format check and a production build for the client.
- **Deploy** (`.github/workflows/deploy.yml`): after CI passes on `main`:
  1. builds the server image and pushes it to `ghcr.io`, tagged with the commit SHA;
  2. copies `docker-compose.prod.yml` and `infra/Caddyfile` to the server;
  3. over SSH, pulls the image and runs `docker compose up -d`.

  On start, the API and worker apply any pending migrations; an advisory lock makes sure only one of them runs them.
- **Frontend:** Vercel builds `client/` on every push (`client/vercel.json`).
- **Everything that talks to the database is in one AWS region.** EC2, RDS and SQS sit together: each assignment makes several database round trips, so they must be close to each other.

**One-time setup:**
1. **IAM role:** create a role for EC2 with the SQS policy (`sqs:SendMessage`, `ReceiveMessage`, `DeleteMessage`, `GetQueueAttributes` on the queue ARN).
2. **EC2:** launch in the same region as RDS and SQS, with:
   - Ubuntu Server LTS (26.04 here), `t3.micro` (or `t3.small`);
   - the IAM role from step 1;
   - a security group allowing 80 and 443 from anywhere, and 22 from anywhere too: GitHub Actions deploys over SSH from changing IP addresses. That's safe because the EC2 Ubuntu image accepts only SSH keys, never passwords;
   - under *Advanced details*, **Metadata response hop limit: 2**. Containers are one network hop further from the instance, and with the default of 1 they can't reach the IAM role's credentials.

   Then install Docker and the Compose plugin:
   ```bash
   sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2
   sudo systemctl enable --now docker && sudo usermod -aG docker ubuntu
   ```
3. **RDS:** in its security group, allow port 5432 **from the EC2 instance's security group**.
4. **Domain:** an `A` record for `API_DOMAIN` (here `api.rapid-dispatch.suryathink.com`) pointing at the instance's Elastic IP. Without your own domain, `<ip-with-dashes>.sslip.io` works (e.g. `13-55-10-20.sslip.io`). Either way Caddy gets a real certificate for it.
5. **On the server**, create `~/rapiddispatch/` containing:
   - `.env` with `API_DOMAIN=…`;
   - `.env.production`, as in the template but with **no AWS keys** and with `CORS_ORIGIN` set to the frontend's URL (a comma-separated list if there are several).

   The image already contains the RDS certificate bundle, so `DATABASE_URL` keeps `sslrootcert=certs/rds-global-bundle.pem`.
6. **GitHub:** add the secrets `EC2_HOST`, `EC2_USER` (`ubuntu`) and `EC2_SSH_KEY`, then the repository **variable** `DEPLOY_ENABLED=true`. Until that variable is set, the deploy workflow is skipped, so pushes don't fail before the server exists.
7. **Vercel:** import the repo with **Root Directory** `client`. No environment variables: the API URL comes from `client/.env.production` in the repo (it's public anyway, since it ends up in the browser bundle). Then add the frontend domain under *Settings → Domains* and its `CNAME` record at the DNS provider.

---

## Architecture

```mermaid
flowchart LR
    UI["Dispatcher board<br/>React SPA<br/>polls every 3s"]

    subgraph Server["Node.js: one codebase, two processes"]
        API["API process<br/>Express"]
        W["Worker process<br/>outbox relay + SMS consumer"]
    end

    DB[("PostgreSQL<br/>bookings, ambulances,<br/>status history,<br/>outbox_events, notifications")]
    Q[["SQS queue<br/>rapiddispatch-events"]]
    DLQ[["Dead-letter queue"]]

    UI -- "HTTP / JSON" --> API
    API -- "one transaction:<br/>business change + outbox row" --> DB
    W -- "claim pending events" --> DB
    W -- "publish" --> Q
    Q -- "long poll" --> W
    Q -. "after 5 failed receives" .-> DLQ
    W -- "record sent SMS<br/>(dedupe by event id)" --> DB
```

- **The API never calls SQS.** It only writes to Postgres. SQS being slow or down cannot fail or slow down a booking.
- **The worker is a separate process** from the same code and Docker image (`dist/worker.js`). It can be scaled or restarted without touching the API.
- **Postgres is the source of truth** for bookings, statuses and which events still need sending.

### Layers inside the server

```
routes/        URL → controller
controllers/   HTTP only: validate input (zod), call a service, send the response
services/      business rules, transactions, lock order
queries/       *.db.ts files: the only place with SQL. Every function takes the transaction client first
domain/        pure functions and types: status rules, distance/ETA, errors. No database access
workers/       outboxRelay.ts, notificationConsumer.ts
queue/         QueuePublisher / QueueConsumer interfaces and the SQS implementation
```

Errors are classes (`NotFoundError`, `ConflictError`, `ValidationError`). One error middleware turns them into the JSON error format. Express 5 forwards errors from async handlers automatically, so controllers need no try/catch.

---

## A booking from start to finish: the end-to-end flow

This section follows one booking through the whole system: what the dispatcher clicks, what is written where, how the patient's SMS travels, and how the board finds out.

### 1. The pieces

```
                         ┌──────────────────────────── AWS ─────────────────────────────┐
  Dispatcher's browser   │  EC2 (Docker Compose)                                        │
 ┌───────────────────┐   │ ┌─────────┐    ┌──────────────┐                              │
 │ React app (Vercel)│───┼▶│  Caddy  │───▶│  API         │──┐                           │
 │ Board / Summary / │   │ │ (HTTPS) │    │  Express     │  │ reads & writes            │
 │ Messages tabs     │   │ └─────────┘    │  (never      │  ▼                           │
 │ polls every 3s    │   │                │   calls SQS) │ ┌──────────────────────────┐ │
 └───────────────────┘   │                └──────────────┘ │  RDS Postgres            │ │
                         │                                 │  ambulances, bookings,   │ │
                         │                ┌──────────────┐ │  booking_status_history, │ │
                         │                │  WORKER      │◀▶│  outbox_events,          │ │
                         │                │ ① outbox     │ │  notifications           │ │
                         │                │    relay     │ └──────────────────────────┘ │
                         │                │ ② SMS        │      ┌──────────────────┐    │
                         │                │    consumer  │◀────▶│ SQS queue + DLQ  │    │
                         │                └──────────────┘      └──────────────────┘    │
                         └──────────────────────────────────────────────────────────────┘
```

- **API:** handles every dispatcher action and only ever talks to Postgres.
- **Worker:** a separate process (same code, different entrypoint) that moves events from Postgres to SQS and sends the SMS.
- **Frontend:** polls the API every 3 seconds. Nothing is pushed to it.

### 2. The lifecycle: what each click writes

Every row below is **one transaction**: all of its writes commit together, or none of them do. Every status change starts by locking the booking row (`SELECT … FOR UPDATE`).

| Dispatcher action | Endpoint | Written in one transaction | Patient SMS? |
|---|---|---|---|
| **Create booking** | `POST /bookings` | `bookings` row (status `requested`), history row `NULL → requested` | No |
| **Assign ambulance** | `POST /bookings/:id/assign` | Lock booking; pick and lock the nearest free ambulance (`FOR UPDATE SKIP LOCKED`) and mark it `busy`; booking becomes `assigned` with ambulance and ETA; history row; **`outbox_events` row `booking.assigned`** | **Yes** |
| **En route** | `PATCH /bookings/:id/status` | Booking `en_route`, history row | No |
| **At pickup** | `PATCH …/status` | Booking `at_pickup`, history row | No |
| **To hospital** | `PATCH …/status` | Booking `to_hospital`, history row | No |
| **Complete** | `PATCH …/status` | Booking `completed`, history row, ambulance back to `available`, **`outbox_events` row `booking.completed`** | **Yes** |
| **Cancel** (any time before `to_hospital`) | `PATCH …/status` | Booking `cancelled`, history row, ambulance freed if one was assigned | No |

The API's work ends at `COMMIT`: it answers the browser immediately and never waits for the SMS.

### 3. Moves are always forward, and only once

Each status change runs this check while holding the booking's row lock:

```
lock booking (FOR UPDATE) → is current → target allowed? → update + history row → COMMIT
                                     └─ no → 409 INVALID_TRANSITION, nothing written
```

The allowed moves (`server/src/domain/statusTransitions.ts`) only go forward, so:

| Situation | Result |
|---|---|
| Booking is `to_hospital`, a late or repeated request says `at_pickup` | **409**, booking stays `to_hospital`, no history row |
| Skipping a step (`assigned` → `at_pickup`) | **409** |
| Double click: two requests for `en_route → at_pickup` at the same moment | The second waits on the row lock, then sees `at_pickup` already set: **one 200, one 409, one history row** |
| Cancel and En route clicked at the same moment | Serialised by the lock: whichever runs second sees the new status and is checked against it, so the history stays consistent |

All four cases are covered by integration tests in `tests/integration/status.api.test.ts`.

### 4. How the patient's SMS travels (the transactional outbox)

**The outbox is the `outbox_events` table:** a list of messages waiting to go out, written in the **same transaction** as the booking change.

```mermaid
sequenceDiagram
    participant API
    participant DB as Postgres
    participant R as Outbox relay (worker)
    participant Q as SQS
    participant C as SMS consumer (worker)
    API->>DB: BEGIN, update booking/ambulance, INSERT outbox_events (pending), COMMIT
    loop every second
        R->>DB: SELECT pending events FOR UPDATE SKIP LOCKED
        R->>Q: publish event
        R->>DB: status = published
    end
    Q->>C: deliver (long poll)
    C->>DB: BEGIN, INSERT notifications (event_id UNIQUE)
    C->>C: send SMS (logged)
    C->>DB: COMMIT
    C->>Q: delete message
```

| Part | What it is | Why |
|---|---|---|
| **Outbox** (`outbox_events`) | Event row written with the booking change | Fixes the dual-write problem: the booking change and its SMS event commit together or not at all |
| **Relay** (`outboxRelay.ts`) | Publishes pending rows to SQS, retrying with backoff; sends directly after 30s if SQS stays down | Nothing is lost while SQS is unreachable: at-least-once delivery |
| **Queue** (SQS + DLQ) | Carries events to the consumer; broken messages end up in the dead-letter queue | Retries, visibility timeout and long polling with no servers to run |
| **Idempotent consumer** (`notificationConsumer.ts` + `notifications`) | Inserts a row keyed on the unique `event_id`, then sends | At-least-once means duplicates can arrive; the unique key turns them into a no-op, so one SMS per event |

### 5. How the board shows it

| Every | Request | Feeds |
|---|---|---|
| 3s | `GET /bookings?active=true` | The board columns |
| 3s | `GET /notifications` | The Messages tab and the "SMS sent" line on each card |
| 5s | `GET /ambulances` | The fleet strip |
| After any click | All of the above, immediately | Instant feedback |

The Messages tab shows each SMS's journey: **In outbox** (event `pending`), then **On SQS** (`published`), then **Sent** (a `notifications` row exists, via SQS or direct).

**In one line:** the API only writes to Postgres; the booking change and its "send SMS" event commit together in the outbox; the worker delivers the event through SQS to a consumer that sends each SMS exactly once; and the frontend polls the API to show all of it live.

---

## Transactional outbox: how SMS notifications are sent

### The problem: one action, two systems

When a dispatcher assigns an ambulance, two things must happen:
1. Postgres records the assignment.
2. A message goes to SQS, so the patient gets an SMS.

Postgres and SQS cannot share a transaction, so whichever order you pick, something can go wrong:

| Approach | What goes wrong |
|---|---|
| Commit, then publish to SQS | The process crashes, or SQS is down, after the commit: the assignment is saved but **the SMS is never sent**. |
| Publish to SQS, then commit | The commit fails or rolls back: the patient gets an SMS for **an assignment that never happened**. The booking row also stays locked during a network call. |

### The solution: write the event to Postgres in the same transaction

The API writes an `outbox_events` row **in the same transaction** as the business change. Either both are saved or neither is. A separate worker then reads the outbox and publishes to SQS.

```mermaid
sequenceDiagram
    autonumber
    participant D as Dispatcher
    participant API as API
    participant DB as Postgres
    participant R as Worker: outbox relay
    participant Q as SQS
    participant C as Worker: SMS consumer

    D->>API: POST /api/bookings/42/assign
    API->>DB: BEGIN
    API->>DB: lock booking, pick and lock ambulance
    API->>DB: UPDATE booking (assigned, ETA) and ambulance (busy)
    API->>DB: INSERT status history row
    API->>DB: INSERT outbox_events (booking.assigned, pending)
    API->>DB: COMMIT: all of it, or none of it
    API-->>D: 200 + updated booking

    loop every second
        R->>DB: claim due pending events (FOR UPDATE SKIP LOCKED)
        R->>Q: SendMessage { eventId, type, payload }
        R->>DB: mark event published
    end

    C->>Q: ReceiveMessage (long poll, 20s)
    Q-->>C: message
    C->>DB: BEGIN, INSERT notifications (event_id UNIQUE)
    Note over C,DB: 0 rows inserted = already sent: skip
    C->>C: send SMS (logged)
    C->>DB: COMMIT
    C->>Q: DeleteMessage
```

Events are written for `booking.assigned` (in the assign transaction) and `booking.completed` (in the status-update transaction). The event payload carries everything the SMS needs (name, phone, vehicle, ETA, hospital), so the consumer never has to call the API.

### Why a transaction, and what the outbox gives us

**Why one transaction:** a booking change touches several rows (booking, ambulance, history, event). One transaction makes them **all-or-nothing**: no ambulance left `busy` for a booking that was never assigned, and no SMS event for a change that rolled back.

**What the outbox gives us:**
- **No lost and no ghost SMS:** the event is saved if and only if the booking change is saved.
- **The API never depends on SQS:** no network call inside the transaction, so row locks stay short, and bookings keep working while SQS is slow or down.
- **Guaranteed delivery:** events wait in Postgres and are retried until delivered (at-least-once). The idempotent consumer turns that into one SMS per event.
- **An audit trail:** every event, its attempts and its delivery are recorded, which the Messages tab shows.

**At a much larger scale:**
- **More relays:** `FOR UPDATE SKIP LOCKED` lets many relay workers run side by side, each claiming different events, with no coordination.
- **More consumers:** SQS scales on its own, and consumers can be added (or moved to Lambda) independently of the API.
- **More services listening:** publish to SNS and fan out to one SQS queue per service (billing, analytics, hospital alerts) without changing the API.
- **No polling:** replace the polling relay with change data capture (Debezium reading the Postgres write-ahead log), which removes polling load and latency.
- **A table that doesn't grow forever:** delete or partition old published events after a retention period.

The core guarantee doesn't change with scale: a booking change and its event are committed together.

### Outbox relay (`server/src/workers/outboxRelay.ts`)

- **Runs every second** and claims up to 20 due events with `FOR UPDATE SKIP LOCKED`. Several worker copies can run side by side without publishing the same event twice at once.
- **Locks only outbox rows,** never bookings or ambulances, so publishing never blocks dispatchers.
- **On failure it retries with growing gaps:** 1s, 2s, 4s … at most 5 minutes apart, using a `next_attempt_at` column.

### SMS consumer (`server/src/workers/notificationConsumer.ts`): idempotent

- **Why duplicates happen:** the outbox gives **at-least-once** delivery. If the relay crashes after publishing but before marking the event, it publishes again; SQS standard queues can also deliver a message twice.
- **How the consumer handles them:** `notifications.event_id` is `UNIQUE`, and the consumer runs `INSERT … ON CONFLICT (event_id) DO NOTHING`. If no row is inserted, the event was already handled: it deletes the message without sending another SMS.
- **The SMS is sent inside the transaction, before COMMIT.** If the worker crashes before the commit, nothing is recorded and the redelivered message sends it. Recording first and sending after would lose the SMS on a crash.
- **Two copies of the same event at the same moment:** the second insert waits on the unique index until the first commits, then conflicts and skips.
- **A malformed message** is not deleted. SQS redelivers it, and after 5 attempts moves it to the dead-letter queue for inspection.

### When SQS is down

Bookings keep working: the API never calls SQS, and events wait safely in Postgres.

| Time since the event was created | What the relay does |
|---|---|
| Under 30 seconds | Retries with growing gaps |
| 30 seconds or more | **Sends the SMS directly** through the same idempotent code the consumer uses, and marks the event `sent_directly`. If SQS later delivers it as well, the duplicate check means the patient still gets one SMS. |
| 24 hours | Gives up on SQS and marks the event `failed`, for someone to look at |

`GET /api/health` shows all of this: whether SQS is reachable, and whether the worker is keeping up (judged from the age of the oldest pending outbox event).

### Seeing it work: the Messages page

There is no real SMS provider, so "sending" is a log line. To make sends visible without reading logs, `GET /api/notifications` and the **Messages** tab show every patient SMS and where it is:

| State | Meaning | How it's derived |
|---|---|---|
| **In outbox** | Saved with the booking change; not yet published (retry count shown while SQS is failing) | outbox event `pending`, no notification yet |
| **On SQS** | Published; waiting for the consumer | outbox event `published`, no notification yet |
| **Sent** | The worker sent it, with the path (`sqs`, or `direct` when SQS was down) and seconds since the booking change | a `notifications` row exists |
| **Failed** | The relay gave up after 24h | outbox event `failed` |

The feed is the outbox joined to `notifications` on `event_id`. A *Sent* entry is therefore proof the SMS went out: the notification row commits in the same transaction as the send. Each `notifications` row records `delivered_via` (`sqs` from the consumer, `direct` from the relay's fallback). In production an SMS usually takes about a second, so most entries go straight from *In outbox* to *Sent* between two polls.

---

## Assigning an ambulance without race conditions

`POST /api/bookings/:id/assign` runs in **one transaction**:

1. **Lock the booking:** `SELECT … FROM bookings WHERE id = $1 FOR UPDATE`. Two dispatchers assigning the **same** booking are serialised: the second waits, then sees `assigned` and gets `409 BOOKING_NOT_ASSIGNABLE`.
2. **Pick and lock the best free ambulance**, all in one query:
   ```sql
   SELECT … FROM ambulances
   WHERE status = 'available'
   ORDER BY
     CASE WHEN <critical> AND type = 'ALS' THEN 0
          WHEN NOT <critical> AND type = 'BLS' THEN 0
          ELSE 1 END,
     <haversine distance to pickup>
   LIMIT 1
   FOR UPDATE SKIP LOCKED
   ```
   - **Critical:** nearest free **ALS** (advanced life support). If none is free, nearest BLS.
   - **Urgent / normal:** nearest free **BLS**, keeping ALS units free for critical calls. Falls back to ALS.
   - **`SKIP LOCKED`:** two dispatchers assigning **different** bookings at the same moment never get the same ambulance. The second skips the row the first has locked and takes the next nearest.
   - No free ambulance: `409 NO_AMBULANCE_AVAILABLE`.
3. **Mark the ambulance busy and the booking assigned,** with ETA = distance at an average 30 km/h city speed.
4. **Insert a status-history row and the `booking.assigned` outbox event.**
5. **COMMIT.**

**Safety nets:**
- **Lock order:** every code path locks the booking first, then the ambulance, which rules out deadlocks.
- **A partial unique index** on `bookings(ambulance_id) WHERE status IN ('assigned','en_route','at_pickup','to_hospital')` makes it impossible at the database level for one ambulance to be on two active bookings, even if the application had a bug. A violation becomes `409 CONFLICT`.
- **`lock_timeout` is 3s,** so a request never hangs on a lock. A timeout becomes `503`, "busy, please retry".
- **Transactions contain no network calls.**

The concurrency is tested for real against Postgres: 5 bookings, 1 ambulance, all assigned in parallel gives exactly one 200 and four 409s.

---

## Creating a booking exactly once: idempotency keys

Row locks don't help with **creating** a booking: it is a new row, so there is nothing to lock yet, and two `POST /bookings` requests are simply two INSERTs. The common way to get a duplicate is a **lost response**: the server saves the booking, the response never arrives (network drop, timeout), the dispatcher sees an error and clicks **Create** again. A duplicate booking means two ambulances could be sent to one emergency.

Only the client knows "this is the same request again", so it says so with an `Idempotency-Key` header. **The header is required:** every booking is created through it, so no client can forget the protection.

```mermaid
sequenceDiagram
    participant B as Browser
    participant API as API
    participant DB as Postgres
    B->>API: POST /bookings (Idempotency-Key: K)
    API->>DB: INSERT booking (idempotency_key K, request_hash H), COMMIT
    API--xB: 201 (response lost)
    B->>API: POST /bookings again, same key K
    API->>DB: SELECT booking WHERE idempotency_key = K
    API-->>B: 200, the same booking, Idempotent-Replayed: true
```

**Server:**
- `bookings.idempotency_key` is `UNIQUE`, stored with `request_hash`: the SHA-256 of the validated booking fields.
- **Key seen before, same hash:** return that booking with `200` and `Idempotent-Replayed: true`. Nothing new is written.
- **Key seen before, different hash:** `422 IDEMPOTENCY_KEY_REUSED`. A key belongs to exactly one booking; the server never returns or overwrites a different one.
- **Two copies at the same moment:** neither has committed yet, so both try to insert. The `UNIQUE` constraint makes the second wait for the first, then fail with `23505`. The service catches exactly that constraint and returns the first booking.
- **No header (or a malformed one):** `400 VALIDATION_ERROR` and nothing is created. For a manual test, add `-H "Idempotency-Key: $(uuidgen)"` (any 8 to 100 letters, digits, `-` or `_`).

**Browser (`client/src/lib/idempotency.ts`):**
- **One key per booking attempt,** reused for every retry of that attempt: a lost response, a double click, or a page refresh followed by submitting again.
- **sessionStorage keeps only `{ key, bodyHash, createdAt }`.** `bodyHash` is a SHA-256 fingerprint, so no patient details are stored.
- **The key is reused only for the exact same booking** (same fingerprint) **and for at most 10 minutes.** A leftover key can never be attached to a different booking; the server's hash check is the safety net if it somehow were.
- **Cleared as soon as the booking is created.** sessionStorage is per tab and disappears when the tab closes.
- **On a replay** the dispatcher sees "This booking was already created: Ravi Kumar (#41)" instead of "Booking created".

**What it doesn't cover:** two different dispatchers, or two tabs, entering the same patient. Those are two separate requests, and only a person can tell a duplicate from a second genuine emergency. A "similar active booking exists" warning would be the right tool there, not an automatic block.

---

## Booking statuses

```mermaid
stateDiagram-v2
    [*] --> requested
    requested --> assigned: POST /assign
    requested --> cancelled
    assigned --> en_route
    assigned --> cancelled
    en_route --> at_pickup
    en_route --> cancelled
    at_pickup --> to_hospital
    at_pickup --> cancelled
    to_hospital --> completed
    completed --> [*]
    cancelled --> [*]
```

- **Every other move returns `409 INVALID_TRANSITION`,** and the message lists the allowed moves.
- **`assigned` is only reachable through `POST /assign`,** never through `PATCH /status`.
- **On `completed` or `cancelled`,** the ambulance becomes available again **in the same transaction**.
- **Every change writes a `booking_status_history` row,** so each status has a timestamp.
- **The backend owns these rules.** Every booking in an API response includes `allowedTransitions`, and the frontend draws its buttons from that list. The frontend contains no status logic.

---

## API

Base path `/api`, JSON everywhere. In production: `https://api.rapid-dispatch.suryathink.com/api`.

| Method | Path | What it does |
|---|---|---|
| `POST` | `/bookings` | Create a booking (status `requested`). `201`. Requires an `Idempotency-Key` header: a retry with the same key returns the same booking with `200` |
| `GET` | `/bookings` | List with `?status=requested,assigned` or `?active=true`, `?priority=`, `?page=`, `?limit=` (max 100). Ordered critical → urgent → normal, then oldest first |
| `GET` | `/bookings/:id` | One booking plus its status history |
| `POST` | `/bookings/:id/assign` | Assign the best free ambulance (see above) |
| `PATCH` | `/bookings/:id/status` | `{ "status": "en_route" }`: move to the next status |
| `GET` | `/ambulances` | Fleet with status (`?status=available`), and the active booking id for busy ones |
| `GET` | `/reports/daily-summary` | `?date=YYYY-MM-DD` (IST; default today): bookings per status, and average minutes from `requested` to `at_pickup` |
| `GET` | `/notifications` | `?limit=` (max 100, default 50): the newest patient SMS, newest first, each with its state (`in_outbox` → `on_queue` → `sent`, or `failed`), how it was sent (`sqs`, or `direct` when SQS was down), and seconds from the booking change to the send |
| `GET` | `/health` | Database, SQS and worker status. `503` only when the database is down |

**Create a booking:**
```json
POST /api/bookings
Idempotency-Key: 6f1c2a9e-1b7d-4c3e-9a51-2d8f0e4b7c61

{
  "patientName": "Ravi Kumar",
  "phone": "9876543210",
  "pickup": { "lat": 17.4435, "lng": 78.3772 },
  "destinationHospital": "Care Hospitals, Banjara Hills",
  "priority": "critical"
}
```
- **Phone:** a 10-digit Indian mobile number.
- **Pickup:** must be inside the Hyderabad area (lat 17.20–17.65, lng 78.20–78.70).
- **Unknown fields,** such as a client-supplied `status`, are rejected.

**A booking in every response:**
```json
{
  "id": 42,
  "patientName": "Ravi Kumar",
  "phone": "9876543210",
  "pickup": { "lat": 17.4435, "lng": 78.3772 },
  "destinationHospital": "Care Hospitals, Banjara Hills",
  "priority": "critical",
  "status": "assigned",
  "ambulance": { "id": 3, "vehicleNumber": "TS09EA1003", "type": "ALS" },
  "etaMinutes": 7,
  "allowedTransitions": ["en_route", "cancelled"],
  "createdAt": "2026-12-13T10:15:00.000Z",
  "updatedAt": "2026-12-13T10:15:04.000Z"
}
```

**Errors** always look the same:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "phone", "issue": "must be a 10 digit Indian mobile number" }]
  }
}
```
Codes: `VALIDATION_ERROR` 400, `NOT_FOUND` 404, `INVALID_TRANSITION` / `BOOKING_NOT_ASSIGNABLE` / `NO_AMBULANCE_AVAILABLE` / `CONFLICT` 409, `IDEMPOTENCY_KEY_REUSED` 422, `SERVICE_BUSY` 503, `INTERNAL_ERROR` 500. Internal details are never sent to the client.

---

## Data model

Migrations in `server/src/db/migrations/` run in order on startup. Each runs in its own transaction, recorded in `schema_migrations`, under an advisory lock so two processes never migrate at once.

```mermaid
erDiagram
    ambulances ||--o{ bookings : "assigned to"
    bookings ||--o{ booking_status_history : "has"
    ambulances {
        bigint id PK
        text vehicle_number UK
        ambulance_type type "ALS or BLS"
        float lat
        float lng
        ambulance_status status "available or busy"
    }
    bookings {
        bigint id PK
        text patient_name
        text phone
        float pickup_lat
        float pickup_lng
        text destination_hospital
        booking_priority priority
        booking_status status
        bigint ambulance_id FK "partial unique while active"
        int eta_minutes
        text idempotency_key UK "from the client; NULL only on rows created before it was required"
        text request_hash "SHA-256 of the request body"
    }
    booking_status_history {
        bigint id PK
        bigint booking_id FK
        booking_status from_status
        booking_status to_status
        timestamptz changed_at
    }
    outbox_events {
        bigint id PK "also the eventId"
        text event_type
        jsonb payload
        text status "pending, published, sent_directly, failed"
        int attempts
        timestamptz next_attempt_at
    }
    notifications {
        bigint id PK
        bigint event_id UK "the idempotency key"
        bigint booking_id
        text message
        text delivered_via "sqs or direct"
        timestamptz sent_at
    }
```

### Tables at a glance

| Table | One row is… | Written by | Read by | Why it matters |
|---|---|---|---|---|
| `ambulances` | One vehicle in the fleet | Seed; assign (→ busy); complete/cancel (→ available) | Assignment, fleet strip, Summary page | The pool the dispatcher assigns from. `status` is what assignment locks and flips |
| `bookings` | One patient request | Create, assign, every status change | Board, booking details, reports | The core record. Its status, ambulance and ETA drive the whole board |
| `booking_status_history` | One status change of one booking | Every create and transition, in the same transaction | Booking details, daily summary | A timestamp for every status change (required), and the source of "average time to pickup" |
| `outbox_events` | One event to tell the patient about (assigned or completed) | Assign and complete, in the **same transaction** as the change | Outbox relay, Messages feed | Makes the booking change and its SMS event atomic: the transactional outbox |
| `notifications` | One SMS actually sent | The worker, in the same transaction as the send | Messages feed | The idempotency record (one SMS per event) and the proof that it was sent |
| `schema_migrations` | One applied migration file | Migration runner on startup | Migration runner | Each migration runs exactly once, in order |

### What each table holds

**`ambulances`**: the fleet (12 seeded around Hyderabad, 6 ALS and 6 BLS).

| Column | Meaning |
|---|---|
| `vehicle_number` | Registration plate, e.g. `TS09EA1001`. Unique |
| `type` | `ALS` (advanced life support, preferred for critical cases) or `BLS` (basic) |
| `lat`, `lng` | Current position, used to find the nearest free ambulance |
| `status` | `available` or `busy`. Assignment sets busy; completing or cancelling sets it back to available |

**`bookings`**: one row per patient request.

| Column | Meaning |
|---|---|
| `patient_name`, `phone` | Who to pick up and who gets the SMS |
| `pickup_lat`, `pickup_lng` | Pickup point (validated to the Hyderabad area) |
| `destination_hospital` | Where the patient is taken |
| `priority` | `critical`, `urgent` or `normal`. Decides board order and ALS/BLS preference |
| `status` | Where the trip is: `requested` → `assigned` → `en_route` → `at_pickup` → `to_hospital` → `completed`, or `cancelled` |
| `ambulance_id` | The assigned ambulance. NULL while requested. A partial unique index allows it on only **one active** booking at a time |
| `eta_minutes` | Estimated arrival, from straight-line distance at 30 km/h |
| `idempotency_key`, `request_hash` | The client's key for this booking attempt and a hash of the request, so a retried create returns the same booking instead of a duplicate |

**`booking_status_history`**: the audit trail of each booking.

| Column | Meaning |
|---|---|
| `booking_id` | Which booking |
| `from_status`, `to_status` | The move (`from_status` is NULL for the first `requested` row) |
| `changed_at` | When it happened |

**`outbox_events`**: events waiting to be (or already) sent to SQS.

| Column | Meaning |
|---|---|
| `id` | Also the `eventId` the consumer deduplicates on |
| `event_type` | `booking.assigned` or `booking.completed` |
| `payload` | Everything the SMS needs (name, phone, vehicle, ETA, hospital), so the consumer never queries bookings |
| `status` | `pending` → `published`, `sent_directly` (SQS was down, the worker sent it itself), or `failed` (gave up after 24h) |
| `attempts`, `last_error`, `next_attempt_at` | Retry bookkeeping: backoff from 1s up to 5 minutes |

**`notifications`**: one row per SMS sent.

| Column | Meaning |
|---|---|
| `event_id` | The outbox event it came from. **Unique**, which is what stops a duplicate SMS when the same event arrives twice |
| `booking_id` | Which booking it was about |
| `message` | The exact text sent |
| `delivered_via` | `sqs` (normal path) or `direct` (fallback while SQS was down) |
| `sent_at` | When it was sent |

### Design notes

- **IDs are `bigint GENERATED ALWAYS AS IDENTITY`.** New rows always go at the right-hand end of the primary-key index, which keeps inserts cheap and the index compact.
- **Check constraints** keep the data consistent:
  - `requested` has no ambulance, while `assigned` through `completed` must have one;
  - coordinates must be within range.
- **Indexes match the queries:**
  - status + priority + created_at for the board;
  - a partial index on due pending outbox events for the relay.
- **`notifications` deliberately has no foreign key.** The consumer acts only on the event payload and could run as a separate service. The Messages feed joins it to `outbox_events` only for reading, in the API.

---

## Frontend

- **Three pages, switched by tabs** (no router needed):
  - **Board:** the fleet strip at the top, then a five-column board (requested → to hospital) with a priority filter.
  - **Summary:** the daily report, with a date picker.
  - **Messages:** every patient SMS, live. Each one moves from *In outbox* to *On SQS* to *Sent* as the worker handles it, showing the text, the phone number, the delivery path and how long it took. It's read from the `notifications` table, which the worker writes in the same transaction as the send, so an entry marked *Sent* has really been sent. Reviewers can watch the transactional outbox work without reading the worker's logs.
- **Cards:**
  - critical bookings come first in every column, with a red outline;
  - each card shows the phone, where the pickup is (nearest known area), the hospital, and the ambulance with its ETA;
  - its buttons come from `allowedTransitions`;
  - a line shows whether the patient's SMS has been sent yet.
- **Phone numbers are shown and logged in full,** because this is an assignment with made-up data. A real production system would mask them (e.g. `98XXXXXX10`) on the shared dispatch screen and in logs.
- **New booking** opens a pop-up form. Validation errors from the API appear under the matching fields, and every other error shows as a toast with the server's message.
- **Real-time is done by polling:** bookings and messages every 3s, the fleet every 5s, the summary every 30s, and everything immediately after any change. `usePolling`:
  - uses a `setTimeout` chain, so requests never overlap;
  - aborts the in-flight request before starting a new one, so a stale response can't overwrite a newer one;
  - pauses while the tab is hidden;
  - keeps the last good data on errors.

---

## Tests

```bash
docker compose up -d postgres   # tests use a separate database, rapiddispatch_test, created automatically
cd server
npm test                        # 231 tests, 20 suites
npm run typecheck
```

| Area | What is covered |
|---|---|
| Status rules (unit) | Every allowed move, every rejected move, cancel rules |
| Validation (unit) | Booking body, query filters, ids, environment checks (production refuses dev values) |
| Assignment (integration) | Critical prefers ALS even when a BLS is closer; falls back to BLS; non-critical prefers BLS; 404 / 409 cases |
| Concurrency (integration) | 1 ambulance + 5 parallel assigns = exactly one success; the same booking assigned twice in parallel = one 200, one 409 |
| Lifecycle (integration) | requested → completed frees the ambulance and writes history and outbox rows; invalid moves return 409 |
| Outbox (integration) | Publish order, no double publish, retry backoff, direct send after 30s, give up after 24h |
| Consumer | The same event delivered twice = one notification row and one SMS; malformed messages are left for the DLQ; the delivery path is recorded |
| Notifications feed (integration) | An SMS moves from in outbox to on SQS to sent; SQS down shows retries, then sent directly; failed events; newest first and limit; phones never returned in full |
| Idempotency (integration) | A retry with the same key returns the same booking; a request racing an uncommitted identical one waits and returns its booking; the same key with a different body gives 422; a missing or malformed key gives 400 |
| Health, reports, transactions | SQS down shows "degraded"; daily summary in IST; a connection dropped mid-transaction does not crash the worker |

Integration tests run against a real Postgres. Locking behaviour can't be trusted to mocks. The queue is replaced by an in-memory fake that behaves like SQS (messages stay in flight until deleted).

Client checks: `npm run lint` and `npm run build` in `client/`.

---

## Design choices

| Choice | Why |
|---|---|
| **Raw SQL with `pg`**, no ORM | The locking (`FOR UPDATE`, `SKIP LOCKED`, lock order, `lock_timeout`) is the core of this app and must be visible and exact. All SQL lives in `queries/*.db.ts`. |
| **Idempotency key on `POST /bookings`** | A retried request (lost response, double click, refresh) returns the booking it already created. Enforced by a `UNIQUE` column, not by checking first, so it also holds when copies arrive at the same moment. Details [above](#creating-a-booking-exactly-once-idempotency-keys). |
| **Transactional outbox + idempotent consumer** | Saves the booking and its event atomically. Gives at-least-once delivery without SMS for rolled-back changes, and makes duplicates harmless. Details [above](#transactional-outbox-how-sms-notifications-are-sent). |
| **SQS, not Kafka** | This is a low-volume task queue: each event has one consumer and needs reliable retries. SQS gives visibility timeouts, a dead-letter queue and long polling with no servers to run, at near-zero cost. Kafka is a replayable log for high-throughput, multi-consumer streams, which is overkill here. If more services need the same events, add SNS fan-out to several SQS queues first. |
| **No in-memory queue at runtime** | Messages held in one process's memory are lost on restart and invisible to other servers. Development uses LocalStack, a real SQS API. The in-memory queue exists only as a test fake. |
| **Polling, not WebSockets** | A dispatcher board refreshing every 3s is well within what polling handles, and polling survives restarts, proxies and flaky networks with no extra infrastructure. The next step would be Server-Sent Events fed by Postgres `LISTEN/NOTIFY`. |
| **Backend decides allowed moves** | `allowedTransitions` in every response means the status rules exist in one place. The UI cannot offer a move the API would reject. |
| **BLS preferred for non-critical calls** | Keeps the scarcer ALS units free for critical patients. Falls back to ALS when no BLS is free. |
| **Separate worker process** | Publishing and SMS sending can be scaled, restarted or moved (e.g. to a Lambda) without touching the API. |
| **bigint ids** | Sequential keys keep B-tree inserts at the right-hand end of the index and keep keys at 8 bytes. (Without authentication they are guessable; see gaps.) |
| **Strict production config** | Production mode refuses LocalStack endpoints, dummy keys, local databases and non-AWS queue URLs, so a development setting can't reach production by accident. |

---

## Known gaps and next steps

- **Authentication for dispatchers.** There is none yet. With sequential numeric ids, anyone who can reach the API could step through bookings. Login plus per-request authorisation is the first thing to add. Opaque public ids (e.g. UUIDv7) would be a second layer.
- **Real-time push.** Server-Sent Events driven by Postgres `LISTEN/NOTIFY` instead of polling.
- **Geography.** PostGIS with a spatial index instead of a haversine expression over every free ambulance. Live ambulance locations. A hospitals table with coordinates, so a completed trip leaves the ambulance at the hospital rather than its old position, and so there's a real ETA to the hospital.
- **Duplicate warning for separate requests.** Idempotency keys stop retries from creating duplicates, but not two dispatchers entering the same patient. A "similar active booking exists, create anyway?" prompt would cover that.
- **API contract.** An OpenAPI spec, with client types generated from it.
- **Operations:**
  - metrics on outbox lag and SQS errors;
  - an alarm on dead-letter queue depth;
  - zero-downtime deploys (today `docker compose up -d` restarts the API for a few seconds); ECS or a second instance behind a load balancer would fix that.
- **Outbox clean-up.** A scheduled job to delete published events after a retention period, so the table doesn't grow forever. The Messages feed reads the outbox, so it would show only that retention window (or switch to reading `notifications` for older entries).
- **A real SMS provider** (e.g. AWS SNS or Twilio) in place of the log line, with its delivery receipts shown on the Messages page. In India this needs DLT sender registration.
