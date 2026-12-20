# SmartReport Zero-Cost Deployment Guide (₦0 Infrastructure)

## Approved Zero-Cost Stack
- **Source Control**: GitHub (free tier)
- **Frontend Hosting**: Cloudflare Pages (`*.pages.dev` free subdomain)
- **Authentication**: Firebase Authentication (Spark free tier)
- **Database**: Cloud Firestore (Spark free tier)
- **Optional Storage / Edge API**: Cloudflare Workers & Cloudflare R2 (only if enabled within verified free-tier limits)
- **Billing**: Never attach a billing account or upgrade to Firebase Blaze.

## 1. Environment Separation (Testing vs. Live)
SmartReport isolates environments in two independent layers:
1. **Deployment separation** (Cloudflare Pages):
   - Branch `develop` -> `testing.smartreport.pages.dev` (`VITE_SMARTREPORT_ENV=testing`)
   - Branch `main` -> `portal.smartreport.workers.dev` (`VITE_SMARTREPORT_ENV=live`)
2. **Firestore structural path isolation**:
   - Testing data lives strictly under `/environments/testing/schools/{schoolId}/...`
   - Live data lives strictly under `/environments/live/schools/{schoolId}/...`

## 2. Firebase Console Configuration
1. Enable **Google Sign-In** (already configured in AI Studio Firebase provisioning).
2. Optional: Enable **Email/Password Sign-In** under *Firebase Console -> Authentication -> Sign-in method* if you want email/password login alongside Google OAuth.
3. For **QR Teacher Activation without initial email**:
   - Firebase Auth requires a recognized credential (email/password, phone, or federated identity).
   - SmartReport generates single-use SHA-256-hashed expiring QR invitation tokens. When scanned, a teacher activates their account by setting a password mapped to a school-scoped synthetic identity (`<staffId>@<schoolCode>.smartreport.invalid` or their optional email) via a trusted backend Worker / Cloud Function using a Firebase service account *or* completing activation directly with their email/Google login on Spark-only setups.
4. Deploy Firestore Security Rules & Indexes:
   ```bash
   npx firebase deploy --only firestore:rules,firestore:indexes
   ```

## 3. Initial Platform Owner Provisioning
- Never hardcode owner passwords in source code or GitHub.
- Set the authorized owner email in `firestore.rules` (`isPlatformOwner()`), requiring `request.auth.token.email_verified == true`.
- School registration (`/platform/settings.registrationOpen`) defaults to **`false`** until the Platform Owner completes verification inside the Testing Environment and explicitly toggles registration open.

## 4. Software Release & Rollback Workflow
1. Commit changes to the `develop` branch (deploys to Testing Pages URL).
2. Run unit tests: `npx --yes tsx --test src/utils/academicEngine.test.ts`
3. Verify security rules lint: `npx eslint firestore.rules`
4. Record test results and mark the release **Approved** inside the Platform Owner dashboard.
5. Merge `develop` into `main` to publish to the Live Pages URL.
6. To roll back a failed production release: in Cloudflare Pages -> *Deployments* -> select the previous stable deployment -> **Rollback to this deployment**, and update the release status in SmartReport's Owner console.

## 5. Free-Tier Quota Protection
- Every Firestore list query uses bounded `limit(...)` pagination.
- Principal signatures default to validated compressed inline data URLs (`<= 120 KB`) when Cloudflare R2 is not bound, keeping Firebase Cloud Storage (Blaze) completely unnecessary.
- Never attach unnecessary `onSnapshot` listeners or polling loops.
- When a daily free-tier quota is reached, SmartReport displays an explicit quota warning with the midnight-Pacific reset notice and never switches to a paid tier.
