# Deploy Your Own

Alter Ego CRM is a Next.js app that runs on a Firebase project (Firestore, Authentication and
Storage). Any host that runs Next.js works; these are the steps for **Firebase App Hosting**,
with `NEXT_PUBLIC_BACKEND=firebase`.

## Before you start

- A Firebase project with **Firestore**, **Authentication** (Email/Password) and **Storage**
  enabled (Storage holds the invoice files).
- The Firebase CLI: `npm i -g firebase-tools && firebase login`.
- Your own project id. Everything in the repository that says `demo-alter-ego` is a
  placeholder for it (`.firebaserc`, `apps/web/apphosting.yaml`).

## Steps

```bash
# 1. Create the App Hosting backend (links your GitHub repository to Cloud Run).
#    Set its root directory to apps/web: App Hosting reads apphosting.yaml from there.
firebase apphosting:backends:create --project YOUR_PROJECT_ID

# 2. Store the sensitive variables as secrets
firebase apphosting:secrets:set FIREBASE_API_KEY --project YOUR_PROJECT_ID
firebase apphosting:secrets:set FIREBASE_MESSAGING_SENDER_ID --project YOUR_PROJECT_ID
firebase apphosting:secrets:set FIREBASE_APP_ID --project YOUR_PROJECT_ID

# 3. Put your project id, auth domain and public origin in apps/web/apphosting.yaml,
#    and your origin in cors.json
#    The Content-Security-Policy in apps/web/src/lib/csp.ts is enforced: an auth domain outside
#    *.firebaseapp.com, or any other origin the app talks to, has to be added there.

# 4. Deploy the security rules and indexes (Firestore and Storage)
pnpm setup:owner YOUR_UID   # once, before the first deploy (see below)
pnpm rules:build
firebase deploy --only firestore:rules,firestore:indexes,storage --project YOUR_PROJECT_ID

# 5. Let the app read invoice files from your origin
gcloud storage buckets update gs://YOUR_PROJECT_ID.firebasestorage.app --cors-file=cors.json
```

When you update a running deployment, deploy the rules (step 4) before the new app version whenever `firestore/*.rules` changed: the previous rules refuse a field the new app writes. A new app on the old rules fails to save; an old app on the new rules keeps working.

## Which plugins run

Every area is a plugin (`finance`, `consulting`, `accounting`, `rent`). List the ones to run in
`NEXT_PUBLIC_PLUGINS` in `apphosting.yaml`, for example `consulting,accounting` or `finance` alone; `consulting,accounting,rent` run when it is
unset, and `finance`, like a plugin added later, is never on until it is listed. A plugin that needs another one (accounting needs consulting, rent needs accounting; finance needs none) fails the build
when that one is not listed, and so does an unknown id. Settings lists what a deployment runs.

## Who can sign in

Sign-up is closed: the rules admit one user id, `isAllowedUser` in `firestore/base.rules`
(and `storage.rules`), mirrored in `apps/web/src/lib/owner-uid.ts`. The code carries a placeholder
(`OWNER_UID_NOT_SET`) that admits nobody. Create your user in the Firebase console (Authentication),
then run `pnpm setup:owner <uid>` with its uid before you deploy: it writes the uid into all three places
and rebuilds `firestore.rules`. A copy without it lets nobody write. Commit the four changed files
(`owner-uid.ts`, `firestore/base.rules`, `storage.rules`, `firestore.rules`) to the branch App Hosting builds, in your own
copy of this repository, before the rollout: the server reads `owner-uid.ts` from that build, and without it creating API
keys and approving the MCP connector are refused.

## App Check (optional)

App Check makes Firestore, Authentication and Storage refuse requests that do not come from your
web app. The code sends the tokens when `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` is set (a public value, in
`apphosting.yaml`) and sends none when it is not. The code never enforces anything: that is a per-service
switch in the console, flipped last. The server routes (MCP, REST, OAuth) use the Admin SDK, which App
Check does not gate.

1. Enable the reCAPTCHA Enterprise API in the Cloud project, then create a score-based website key for your
   domain (`your-domain.example`; no checkbox challenge, the provider rejects one).
2. In the Firebase console, App Check, register the web app with that key.
3. Put the key in `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` and roll out. The Content-Security-Policy then also admits
   reCAPTCHA (`www.google.com/recaptcha/`, `recaptcha.google.com/recaptcha/`); without the key it does not.
4. Watch the App Check metrics until almost every request carries a valid token.
5. Only then enforce App Check per service. Enforcing earlier locks out whoever has no token yet.

Builds on the mock backend or the emulators never start App Check, whatever the key.

If a visitor's browser cannot reach reCAPTCHA (an ad blocker, a filtering DNS, a proxy, a blocked region), the
app waits 5 seconds for it and then sends the request with a placeholder token instead of waiting for ever. With
nothing enforced, sign-in goes ahead after that delay; once you enforce, it fails with an error on the page.

Any page opened at localhost, an SSH port-forward or tunnel to a deployed server included, uses the debug
provider instead of reCAPTCHA: it prints a debug token in the browser console, to register under App Check in
the console. Cost is per deployment: reCAPTCHA Enterprise has a
free monthly allowance, after which it bills or refuses (see Google's reCAPTCHA pricing page).

## Notes

- **MCP server:** set `MCP_PUBLIC_ORIGIN` in `apphosting.yaml` to the canonical public
  origin. It is also the OAuth issuer, so it must match the URL the connector uses.
- **Fatture in Cloud (optional):** the secret `FIC_ACCESS_TOKEN`, and `FIC_COMPANY_ID` when the token sees several
  companies. See [the setup page](../content/docs/en/deployment/fatture-in-cloud.mdx).
- **Custom domain:** `firebase apphosting:domains` or the console.
- **Local and self-hosted:** see [SELF-HOSTING.md](SELF-HOSTING.md).
