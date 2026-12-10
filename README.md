# What's Tappenin'? platform

This app hosts the links written onto your NFC products. It has three parts:

- **Tag links.** Every product gets a permanent address such as `https://tap.yourdomain.co.uk/t/7K3QX9B`. The chip never changes. What it opens is controlled here, so customers can change it at any time, and you can switch it off if they stop paying.
- **Customer portal** (`/app`). Businesses sign in to:
  - point each tag at a web address or a hosted page
  - build pages: a review page, a business card, a guest guide or a links page
  - see their dashboard: taps, review button clicks, Google review growth and live Tripadvisor ratings (all automatic), and which phones were used
  - manage billing
- **Admin portal** (`/admin`). This is your master dashboard, covering all customers. From it you can:
  - generate tag batches and export them to CSV
  - add customers and assign tags
  - freeze, reactivate, cancel or delete accounts
  - view any customer's dashboard
  - see the activity log

It's a single Node.js app with a SQLite database. There are no other services to run, and it costs a few pounds a month to host.

---

## How freezing works

A tag works only when **both** of these are true:

1. **Your admin setting for the account is Active.** You can freeze or cancel it at any time from the admin portal, and add a reason the customer will see.
2. **The account is paid.** That means one of:
   - the Stripe subscription is active or trialing
   - a payment failed less than `GRACE_DAYS` days ago (7 by default)
   - you've marked the customer "Billed manually / free"

Stripe updates the app automatically through a webhook. Payment fails → grace period → tags freeze → customer pays → tags come back on. Nothing needs to run on a schedule: the check happens on every tap.

When a tag is frozen, anyone who taps it sees a neutral **"Temporarily unavailable"** page. The customer sees a banner in their portal explaining why.

---

## Run it on your computer (try it out)

You need Node.js 22.9 or newer from nodejs.org.

```bash
npm install
npm test                                        # 97 automated checks
DATA_DIR=./demo-data npm run seed-demo          # SAMPLE data, never on your live database
DATA_DIR=./demo-data npm start
```

Open http://localhost:3000 and sign in as `admin@demo.test` or `cafe@demo.test`, password `demo-password-123`. All the demo businesses and numbers are made up.

On Windows PowerShell, set the variable first: `$env:DATA_DIR="./demo-data"`.

---

## Go live

### 1. Host it

Any host that runs Docker or Node and gives you a **persistent disk** will work. Render, Railway and Fly.io are all good choices. With Render, for example:

1. Put this folder in a private GitHub repository.
2. In Render, choose **New → Web Service**, select the repo, and pick **Docker**.
3. Add a **Disk** mounted at `/data`. Without it the database is wiped on every deploy.
4. Add the environment variables from `.env.example` (see below).
5. Under **Settings → Custom domains**, add your domains, for example:
   - `app.yourdomain.co.uk` for the portal
   - `tap.yourdomain.co.uk` for tags

   Both domains can point at the same service.

**Use a domain you'll own forever for `TAP_BASE_URL`.** It's printed into every chip, so it can never change.

### 2. Create your admin account

In your host's shell (on Render: your service → **Shell**):

```bash
npm run create-admin -- you@yourdomain.co.uk "Your Name"
```

It prints a one-time link for setting your password.

### 3. Connect Stripe

1. In Stripe, create a product (for example "What's Tappenin'? subscription") with a monthly and/or yearly price. Copy the price IDs (`price_…`) into `STRIPE_PRICES`, like this: `Monthly:price_123,Yearly:price_456`.
2. Go to **Developers → API keys** and copy the secret key into `STRIPE_SECRET_KEY`.
3. Go to **Developers → Webhooks → Add endpoint**:
   - URL: `https://app.yourdomain.co.uk/stripe/webhook`
   - Events:
     - `checkout.session.completed`
     - `customer.subscription.created`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
     - `customer.subscription.paused`
     - `customer.subscription.resumed`
     - `invoice.paid`
     - `invoice.payment_failed`

   Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
4. Go to **Settings → Billing → Customer portal** and turn it on. This is where customers update their card, see invoices and cancel.
5. Go to **Settings → Billing → Subscriptions and emails** and choose what happens after failed retries. "Mark subscription as unpaid" or "cancel" both work: either one freezes the tags.

Test everything in Stripe's **test mode** with test keys before switching to live keys.

### 4. Email (recommended)

Set `SMTP_URL` and `MAIL_FROM`, using a provider such as Postmark, Brevo or your email host's SMTP details. Invites and password resets will then be emailed. Without email, the admin portal shows invite and reset links for you to send yourself.

### 5. Automatic Google review counts (recommended)

Business owners click **Connect Google** in their portal and sign in with the Google account that manages their Business Profile. The platform then reads their review count and average rating once a day from Google's Business Profile API, so their growth chart updates by itself. It only reads: it never posts, replies or changes anything. Owners can disconnect at any time.

**Tripadvisor:** owners paste their Tripadvisor listing link once. Their rating and review count are then fetched live every time a dashboard is viewed, and are never stored, because Tripadvisor's API terms only allow storing the listing ID. That means there's no Tripadvisor history chart. To switch this on, sign up for the Tripadvisor Content API (tripadvisor.com/developers), restrict the key to your domain and set `TRIPADVISOR_API_KEY`. Tripadvisor bills API calls against a daily budget you set.

**Airbnb and Booking.com:** neither offers an API that a platform like this can join today. Airbnb isn't accepting new API partners, and Booking.com's review API is only for approved connectivity partners. So their review counts can't be pulled in automatically.

Owners never type in review numbers. Taps on "Review us on Google/Tripadvisor" are always counted automatically.

Set this up once, for the whole platform:

1. **Create a Google Cloud project** at console.cloud.google.com.
2. **Request Business Profile API access.** Search for "Google Business Profile API access request", fill in the form for your project and wait for approval. Until Google approves it, the APIs return errors or zero quota.
3. **Enable three APIs** under **APIs & Services → Library**:
   - My Business Account Management API
   - My Business Business Information API
   - Google My Business API (used for review counts)
4. **Set up the OAuth consent screen**:
   - User type: External
   - App name: What's Tappenin'?
   - Add your logo, support email, website and privacy policy link
   - Scope: `https://www.googleapis.com/auth/business.manage`

   This is a sensitive scope, so Google must **verify your app** before the public can use it. Until then, only test users you list can connect, and they see an "unverified app" warning. Submit for verification once everything works.
5. **Create the OAuth client.** Go to **Credentials → Create credentials → OAuth client ID → Web application**, then add this authorised redirect URI:
   `https://app.yourdomain.co.uk/app/google/callback`
   (your `BASE_URL` + `/app/google/callback`).
6. **Set the environment variables:**
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: from step 5.
   - `APP_SECRET`: a long random value, e.g. from `openssl rand -hex 32`. It encrypts stored Google tokens. **Never change or lose it**, or every customer will have to reconnect.

Until these are set, the Reviews page simply asks owners to type their Google count in.

**Your privacy policy** should mention that, if a customer connects Google, you store an encrypted access token and their daily review count and rating.

---

## Day-to-day

### Making products

1. **Admin → Tags → Generate a batch.** Pick the product type and quantity, then download the CSV.
2. **Write each chip.** For each row, write `nfc_url` onto an NTAG213, 215 or 216 chip. You can use the free *NFC Tools* app, or a desktop encoder for bulk jobs. **Lock the chip after writing** so nobody can overwrite it. You never need to rewrite it, because the destination is managed here.
3. **Print the activation code** (`activation_code` in the CSV) on the card that ships with the product. The customer then either:
   - taps the product and chooses **Activate**, or
   - goes to `/app/claim`

   and enters both codes to link the tag to their account.

**Setting up a customer yourself.** Go to **Admin → Customers → Add customer**, enter the tag codes, and send them the invite link.

**Selling without Stripe.** Tick **Billed manually / free** on the customer's page. Their tags then work without a subscription, and you freeze them by hand if they don't pay.

### Backups

Everything lives in `DATA_DIR`: the `tappenin.db` database and the `uploads/` folder.

**Nightly backup (automatic).** Every night after 3am (UK time) the app makes a safe copy of the database plus the uploads folder as one `tappenin-backup-YYYY-MM-DD.tar.gz`, and emails it to `BACKUP_EMAIL` (default: `SUPPORT_EMAIL`, info@whatstappenin.com). Email has to be set up (`SMTP_URL`, `MAIL_FROM`). The last 7 are also kept on the server in `DATA_DIR/backups`. Logins and password-reset links are left out of the copy, so nobody holding a backup can use them.

In admin, **Settings → Backups** shows the last result, lets you download recent backups, and has **Back up now**. Backups contain customer details: keep the emails, but don't forward them.

**Restoring.** Unpack the file (`tar xzf tappenin-backup-….tar.gz`). Stop the app, put `tappenin.db` and the `uploads/` folder into `DATA_DIR` (replacing what's there, and deleting any `tappenin.db-wal` and `tappenin.db-shm`), then start it again. Everyone logs in again afterwards. Stripe and Google connections carry over as long as `APP_SECRET` is the same, so keep a copy of `APP_SECRET` somewhere safe outside Render.

---

## Privacy and legal (Northern Ireland / UK)

**What gets recorded.** For each tap or click: the time, which tag or button, and whether the phone was iPhone, Android or other. No IP addresses, no cookies, no tracking. `/privacy` explains this to people who tap, and every hosted page links to it.

**Which role you're in under data protection law:**
- **Controller** for your customers' account data.
- **Processor** for the content customers put on their pages.

**Before you start charging, you'll need:**
- **Customer terms of service.** Cover subscription, cancellation and freezing, acceptable content, and that tags stop working when unpaid.
- **A short data processing agreement** to sit with those terms.
- **A privacy policy update.** Your website's policy should cover portal accounts, Stripe as a payment processor, and your hosting provider.

**Data deletion requests.** Delete the customer in **Admin → Customers → Delete**, then delete them in Stripe too.

**Reviews.** Google and Tripadvisor forbid rewarding reviews and only asking happy customers. The review page invites everyone equally; keep it that way.

This is guidance, not legal advice.

---

## Security

- **Passwords:** bcrypt-hashed.
- **Sessions:** HTTP-only cookies; set `BASE_URL` to `https://` so they're also marked Secure.
- **Forms:** every form has CSRF protection, and requests from other sites are rejected.
- **Brute force:** sign-in and activation codes are rate-limited.
- **Stripe:** webhooks are signature-checked and each event is processed only once.
- **Content and uploads:**
  - all user content is escaped
  - links must be `http(s)`
  - uploads are checked as real PNG, JPG or WebP files, up to 2 MB
- **Tag codes:**
  - 7 characters from a 32-character alphabet, so about 34 billion combinations
  - activation codes are a separate 8 characters
- **Admin protection:** customers can't see admin pages or other customers' data. Tests cover this.

## Code map

| Path | What it does |
|---|---|
| `src/routes/public.js` | Tag taps `/t/:code`, hosted pages, click tracking, visitor privacy page |
| `src/routes/app.js` | Customer portal and dashboard |
| `src/routes/admin.js` | Admin portal and master dashboard |
| `src/routes/billing.js` | Stripe checkout, billing portal, webhook |
| `src/routes/auth.js` | Sign in, sign up, invites, password reset |
| `src/auth.js` | Sessions, CSRF, freeze rules (`access()`) |
| `src/pages.js` | Hosted page templates |
| `src/stats.js`, `src/charts.js` | Dashboard numbers and charts |
| `src/reviews.js` | Google Business Profile connection and daily review sync |
| `src/db.js` | Database schema |
