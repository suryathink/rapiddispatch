# Running RapidDispatch in production mode

Production mode uses real services instead of local stand-ins:

| | Development (`npm run dev`) | Production (`npm run prod`) |
|---|---|---|
| Database | Postgres in Docker (port 5433) | Amazon RDS for PostgreSQL in Sydney (or Neon) |
| Queue | LocalStack (a local imitation of SQS) | AWS SQS in Sydney (`ap-southeast-2`) |
| Settings file | `server/.env.development` | `server/.env.production` |
| Code | TypeScript, reloads on save | Compiled JavaScript (`dist/`) |

The settings files are never committed. In production the server refuses to start if any setting is missing or still a development value, and lists everything that needs fixing.

You need to set up three things once, all in the AWS Console and all in the **Sydney (`ap-southeast-2`)** region: the database (RDS), the queues (SQS) and an access key that can use only those queues (IAM).

> **Any region works, as long as the database and the queues are in the same one** and `AWS_REGION` matches it. This project uses Sydney. For users in India, Mumbai (`ap-south-1`) would be closer: from India each Sydney round trip adds roughly 150 to 250 ms. To use another region, replace `ap-southeast-2` everywhere below. IAM is global, so the user and key from step 3 work in every region.

> **Before you start: set a budget alert.** AWS bills by usage. In the Console search bar, open **Billing and Cost Management**, then **Budgets**, **Create budget**, and choose **Zero spend budget** (or a monthly budget of, say, $5) with your email. You get an email the moment anything starts costing money.

---

## 1. Database: Amazon RDS for PostgreSQL

Sign in at <https://console.aws.amazon.com>. In the **region selector** (top right, next to your account name), choose **Asia Pacific (Sydney) ap-southeast-2**. Use this region for every step in this guide.

### 1a. Create the database

1. In the search bar at the top, type **RDS** and open **Aurora and RDS**.
2. Left menu: **Databases**, then **Create database**.
3. **Choose a database creation method:** **Standard create** (some consoles call it **Full configuration**). The quick option hides the settings below.
4. **Engine options:** **PostgreSQL**. **Engine version:** the latest **PostgreSQL 16.x** (matches local development).
5. **Templates:** **Free tier**. If your account has no Free tier option, pick **Dev/Test** and follow the same steps; the instance size below keeps it cheap.
6. **Availability and durability:** **Single-AZ DB instance deployment**.
7. **Settings:**
   - **DB instance identifier:** `rapiddispatch-db`
   - **Master username:** `postgres`
   - **Credentials management:** **Self managed**
   - **Master password:** a long password of **letters and digits only** (e.g. 24 characters). Symbols like `#`, `%` or `?` break the connection string unless you URL-encode them, and RDS rejects `/`, `'`, `"`, `@` and spaces anyway.
8. **Instance configuration:** **Burstable classes**, **db.t4g.micro** (or **db.t3.micro**).
9. **Storage:** **General Purpose SSD (gp3)**, **20 GiB**. Open **Additional storage configuration** and **untick Enable storage autoscaling**, so it can't grow on its own.
10. **Connectivity:**
    - **Compute resource:** **Don't connect to an EC2 compute resource**
    - **Virtual private cloud (VPC):** the default VPC
    - **Public access:** **Yes**. You're running the server on your own computer, so the database must be reachable from the internet. The firewall in step 1b still only lets **your** IP in.
    - **VPC security group (firewall):** **Create new**, name it `rapiddispatch-db-sg`
    - **Availability Zone:** No preference
11. **Database authentication:** **Password authentication**.
12. **Monitoring:** turn off **Performance Insights** and **Enhanced Monitoring** if they are on. You don't need them, and they can cost money.
13. Open **Additional configuration** (near the bottom):
    - **Initial database name:** `rapiddispatch`. **Don't skip this**: if it's empty, RDS creates no database for the app, only the built-in `postgres` one.
    - **Backup retention period:** 1 day is enough for a demo.
    - Leave encryption on (it's free).
14. Click **Create database**. Close the "add-ons" pop-up if one appears. Creation takes **5 to 10 minutes**; wait until **Status** shows **Available**.

### 1b. Let your computer through the firewall

The security group is the database's firewall. It lives in the **EC2** console, not in RDS, so clicking it takes you to a different page.

1. Click your database, then the **Connectivity & security** tab.
2. On the right, under **Security**, check that **Publicly accessible** says **Yes**. If it says **No**: **Modify**, then **Connectivity**, **Additional configuration**, choose **Publicly accessible**, then **Continue**, **Apply immediately** and **Modify DB instance**.
3. Under **VPC security groups** (same column), click the group's link (e.g. `rapiddispatch-db-sg (sg-…)` or `default (sg-…)`). This opens **EC2, Security Groups**.
4. Tick the checkbox of that group in the list. Below the list, open the **Inbound rules** tab. You need a rule **PostgreSQL, TCP, 5432** whose source is your IP (`x.x.x.x/32`).
   - A rule whose source is another security group (`sg-…`), as in the `default` group, only lets in AWS resources inside that group, **not** your computer. Leave it, and add your own rule.
5. If your rule is missing or the IP is wrong: **Edit inbound rules**, then **Add rule**. Set **Type** to **PostgreSQL** (the port fills in as 5432) and **Source** to **My IP**, then **Save rules**.

> Home internet IPs change now and then. If the database suddenly times out, repeat step 5 (edit the rule and pick **My IP** again).
> Never use `0.0.0.0/0` (anyone on the internet) as the source.

### 1c. Download the RDS certificate

RDS only accepts encrypted connections, and its certificate is signed by Amazon's own authority, which Node doesn't trust by default. Download Amazon's certificate bundle once so the app can verify it is really talking to your database:

```bash
cd server
mkdir -p certs
curl -o certs/rds-global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

(Or open that URL in a browser and save the file as `server/certs/rds-global-bundle.pem`.) The `certs/` folder is gitignored.

### 1d. Build the connection string

1. Back on **Connectivity & security**, copy the **Endpoint**, like `rapiddispatch-db.abc123xyz.ap-southeast-2.rds.amazonaws.com`.
2. Put this in `server/.env.production`, filling in your password and endpoint:

   ```bash
   DATABASE_URL=postgres://postgres:YOUR_PASSWORD@YOUR_ENDPOINT:5432/rapiddispatch?sslmode=verify-full&sslrootcert=certs/rds-global-bundle.pem
   ```

   - `sslmode=verify-full`: encrypt, and check that the certificate belongs to this host.
   - `sslrootcert=...`: where to find Amazon's certificate. The path is relative to `server/`, where every npm script runs.

You'll check that it works in step 5 (`npm run migrate:prod` creates the tables).

### Saving money when you're not using it

- On the database page, **Actions**, then **Stop temporarily**, pauses the instance (you then pay only for storage). AWS starts it again automatically after 7 days. **Actions**, then **Start**, brings it back in a few minutes.
- When you're finished with the project, **Actions**, then **Delete** removes it. Untick "Create final snapshot" if you don't need a copy of the data.

### Alternative: Neon

To use Neon instead of RDS: open <https://console.neon.tech>, click **Connect**, copy the connection string (it ends in `?sslmode=require`; keep that) and use it as `DATABASE_URL`. No certificate download is needed. Note that Neon's free plan has a monthly compute limit, and our worker queries the database every second, which keeps it awake. Fine for demos, but not for running 24/7.

---

## 2. Queues: AWS SQS (website steps)

Still in the **Sydney (ap-southeast-2)** region (check the region selector, top right).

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
   - **URL**, like `https://sqs.ap-southeast-2.amazonaws.com/123456789012/rapiddispatch-events`. It goes into `.env.production` as `SQS_QUEUE_URL=`.
   - **ARN**, like `arn:aws:sqs:ap-southeast-2:123456789012:rapiddispatch-events`. You need it in the next step.

---

## 3. Access key: an IAM user that can only use this queue

The app needs credentials to talk to SQS (the database uses its own password from step 1, so this user needs no RDS permissions). Create a dedicated user that can do nothing except use this one queue, so a leaked key can't touch anything else in your account.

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
         "Resource": "arn:aws:sqs:ap-southeast-2:123456789012:rapiddispatch-events"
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
DATABASE_URL=postgres://postgres:YOUR_PASSWORD@rapiddispatch-db.abc123xyz.ap-southeast-2.rds.amazonaws.com:5432/rapiddispatch?sslmode=verify-full&sslrootcert=certs/rds-global-bundle.pem
AWS_REGION=ap-southeast-2
AWS_ACCESS_KEY_ID=AKIA................
AWS_SECRET_ACCESS_KEY=........................................
SQS_QUEUE_URL=https://sqs.ap-southeast-2.amazonaws.com/123456789012/rapiddispatch-events
CORS_ORIGIN=http://localhost:4173
LOG_LEVEL=info
```

Do **not** set `AWS_ENDPOINT_URL` in production. It's what points the app at LocalStack.

---

## 5. Run it

```bash
# Once, and again whenever there are new migrations: create/update the tables in the database.
cd server
npm run migrate:prod

# API + worker together, production mode.
npm run prod

# In a second terminal: the production build of the dispatcher page, at http://localhost:4173
cd client
npm run prod
```

The seed (12 sample ambulances) is development-only and refuses to run in production. To put the 12 sample ambulances into the production database for a demo, run the seed once, pointing it at RDS on purpose (bash or Git Bash):

```bash
cd server
# Uses the database from .env.production. NODE_ENV=development set here wins over the file
# (--env-file never overrides a variable that is already set), so the seed's production guard allows it.
NODE_ENV=development npx tsx --env-file=.env.production src/db/seed.ts
```

It's idempotent: running it twice doesn't add duplicates.

### Check it works

1. Open <http://localhost:4173>, create a booking and assign an ambulance.
2. The `npm run prod` terminal shows `[worker] … "msg":"Outbox event published"`, then `"msg":"SMS sent"`.
3. In the SQS console, the queue's **Monitoring** tab shows messages sent and received.

### If the database connection fails

| Error | Cause and fix |
|---|---|
| `connect ETIMEDOUT` / hangs | The firewall is blocking you: your IP changed, or the rule is missing (step 1b). Also check that **Public access** is **Yes**. |
| `self-signed certificate in certificate chain` | `sslrootcert=certs/rds-global-bundle.pem` is missing from `DATABASE_URL`, or you ran the command from outside `server/`. |
| `ENOENT ... rds-global-bundle.pem` | The certificate file isn't downloaded (step 1c). |
| `no pg_hba.conf entry ... no encryption` | `sslmode=verify-full` is missing from `DATABASE_URL`. |
| `password authentication failed` | Wrong password, or it contains symbols that need URL-encoding. Reset it under **Modify**, then **Master password**. |
| `database "rapiddispatch" does not exist` | The **Initial database name** was left empty (step 1a.13). Use `/postgres` at the end of the URL instead, or create the database. |

If a setting is missing, `npm run prod` stops straight away and prints, for example:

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

Check the **Budgets** alert from the start of this guide; it's the reliable answer for your account. Roughly:

- **SQS:** the free tier covers 1 million requests a month. An idle worker makes about 3 long-poll requests a minute (around 130,000 a month), plus a few per booking, so a demo costs nothing.
- **RDS:** db.t4g.micro (or db.t3.micro) with 20 GiB of storage is covered by the AWS free tier on eligible accounts. Older accounts get 750 hours a month for 12 months; newer accounts use free-plan credits. Outside the free tier it is roughly $12 to $15 a month while running. A public IP on the database may add about $3.60 a month. **Stop** the instance when you're not using it, and **delete** it when you're done.
- **IAM:** free.
