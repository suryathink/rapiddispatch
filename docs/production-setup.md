# Running RapidDispatch in production mode

Production mode uses real services instead of local stand-ins:

| | Development (`npm run dev`) | Production (`npm run prod`) |
|---|---|---|
| Database | Postgres in Docker (port 5433) | Neon (hosted Postgres) |
| Queue | LocalStack (a local imitation of SQS) | AWS SQS in Mumbai (`ap-south-1`) |
| Settings file | `server/.env.development` | `server/.env.production` |
| Code | TypeScript, reloads on save | Compiled JavaScript (`dist/`) |

The settings files are never committed. In production the server refuses to start if any setting is missing or still a development value, and lists everything that needs fixing.

You need to set up three things once: the database (Neon), the queues (SQS) and an access key that can use only those queues (IAM).

---

## 1. Database: Neon

1. Sign in at <https://console.neon.tech> and open (or create) your project.
2. Click **Connect** and copy the connection string. It looks like
   `postgresql://user:password@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require`
3. Put it in `server/.env.production` as `DATABASE_URL=`. Keep `?sslmode=require` at the end.

---

## 2. Queues: AWS SQS (website steps)

Sign in at <https://console.aws.amazon.com>. In the **region selector** (top right, next to your account name), choose **Asia Pacific (Mumbai) ap-south-1**. Every step below must happen in this region.

### 2a. Dead-letter queue (where messages go if they keep failing)

1. In the search bar at the top, type **SQS** and open **Simple Queue Service**.
2. Click **Create queue**.
3. **Type:** Standard.
4. **Name:** `rapiddispatch-events-dlq`
5. Under **Configuration**, set **Message retention period** to **14 days** (so failed messages stay long enough to inspect).
6. Leave everything else as it is and click **Create queue**.

### 2b. Main queue

1. Go back to the SQS queue list and click **Create queue** again.
2. **Type:** Standard.
3. **Name:** `rapiddispatch-events`
4. Under **Configuration**:
   - **Visibility timeout:** 30 seconds
   - **Receive message wait time:** 20 seconds (long polling: fewer empty requests)
5. Under **Dead-letter queue**, choose **Enabled**, pick `rapiddispatch-events-dlq`, and set **Maximum receives** to **5**.
6. Click **Create queue**.
7. On the queue's page, under **Details**, copy:
   - **URL**, like `https://sqs.ap-south-1.amazonaws.com/123456789012/rapiddispatch-events`. It goes into `.env.production` as `SQS_QUEUE_URL=`.
   - **ARN**, like `arn:aws:sqs:ap-south-1:123456789012:rapiddispatch-events`. You need it in the next step.

---

## 3. Access key: an IAM user that can only use this queue

The app needs credentials to talk to SQS. Create a dedicated user that can do nothing except use this one queue, so a leaked key can't touch anything else in your account.

### 3a. Create the user

1. In the search bar, type **IAM** and open it.
2. Left menu: **Users**, then **Create user**.
3. **User name:** `rapiddispatch-app`. Leave **"Provide user access to the AWS Management Console"** unchecked; this user is for the app, not a person.
4. Click **Next**. On **Set permissions**, don't add anything yet. Click **Next**, then **Create user**.

### 3b. Allow it to use the queue (and nothing else)

1. Open the user `rapiddispatch-app`, then the **Permissions** tab.
2. **Add permissions**, then **Create inline policy**.
3. Switch the editor to **JSON**, delete what's there, and paste the policy below. Replace the ARN with yours from step 2b.

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "RapidDispatchQueue",
         "Effect": "Allow",
         "Action": [
           "sqs:SendMessage",
           "sqs:ReceiveMessage",
           "sqs:DeleteMessage",
           "sqs:GetQueueAttributes"
         ],
         "Resource": "arn:aws:sqs:ap-south-1:123456789012:rapiddispatch-events"
       }
     ]
   }
   ```

4. Click **Next**, name it `rapiddispatch-sqs-access`, then **Create policy**.

### 3c. Create the access key

1. Still on the user, open the **Security credentials** tab.
2. Under **Access keys**, click **Create access key**.
3. Use case: **Application running outside AWS**, then **Next**, then **Create access key**.
4. Copy both values into `server/.env.production`:
   - **Access key**: `AWS_ACCESS_KEY_ID=`
   - **Secret access key**: `AWS_SECRET_ACCESS_KEY=`

   The secret is shown **only once**. If you lose it, delete the key and create a new one.

> Never share these values (chat, screenshots, commits). If one leaks, go to the same screen, **deactivate and delete** the key, and create a new one.
> When the API runs on an AWS server (EC2), it will use an **IAM role** instead, and no keys are stored at all.

---

## 4. Fill in the settings file

Copy the template if you haven't already, then fill in every value:

```bash
cd server
cp .env.production.example .env.production   # skip if it already exists
```

`server/.env.production` should end up like this (example values):

```bash
NODE_ENV=production
PORT=4000
DATABASE_URL=postgresql://user:password@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require
AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=AKIA................
AWS_SECRET_ACCESS_KEY=........................................
SQS_QUEUE_URL=https://sqs.ap-south-1.amazonaws.com/123456789012/rapiddispatch-events
CORS_ORIGIN=http://localhost:4173
LOG_LEVEL=info
```

Do **not** set `AWS_ENDPOINT_URL` in production. It's what points the app at LocalStack.

---

## 5. Run it

```bash
# Once, and again whenever there are new migrations: create/update the tables in Neon.
cd server
npm run migrate:prod

# API + worker together, production mode.
npm run prod

# In a second terminal: the production build of the dispatcher page, at http://localhost:4173
cd client
npm run prod
```

The seed (12 sample ambulances) is development-only and refuses to run in production. Add ambulances to the Neon database yourself, or run the seed against development only.

### Check it works

1. Open <http://localhost:4173>, create a booking and assign an ambulance.
2. The `npm run prod` terminal shows `[worker] … "msg":"Outbox event published"`, then `"msg":"SMS sent"`.
3. In the SQS console, the queue's **Monitoring** tab shows messages sent and received.

If anything is missing, `npm run prod` stops straight away and prints, for example:

```
Cannot start in production mode. Fix these settings (server/.env.production):
  - SQS_QUEUE_URL: required in production
  - AWS_ACCESS_KEY_ID: required in production
```

---

## What happens if SQS is down

Nothing breaks for dispatchers: bookings are written to Postgres together with an outbox event, and the API never calls SQS.

- **Retries:** the worker retries each event with growing gaps (1s, 2s, 4s … at most 5 minutes apart).
- **After 30 seconds:** if an event still can't reach SQS, the worker sends the SMS itself. The same duplicate check applies, so if SQS later delivers it too, the patient still gets one SMS.
- **After 24 hours:** only if even that keeps failing is the event marked `failed` in `outbox_events` for someone to look at.

## Cost

SQS's free tier covers 1 million requests a month. An idle worker makes about 3 long-poll requests a minute (around 130,000 a month), plus a few per booking, so a demo costs nothing. Neon's free plan covers the database.
