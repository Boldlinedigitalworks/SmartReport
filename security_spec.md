# SmartReport Security Specification (Payload-First TDD)

## 1. Data Invariants
1. Testing (`/environments/testing/...`) and Live (`/environments/live/...`) data stores are strictly separated by Firestore path prefix and validated `env` enum.
2. No user in School A can read, list, create, update, or delete any document inside School B.
3. School registration is closed by default (`/platform/settings.registrationOpen == false`) and can only be opened by the verified Platform Owner.
4. Only the verified Platform Owner (`email_verified == true` and authorized email) can mutate `/platform/settings`, `/platform_releases`, or reset `/environments/testing`.
5. No ordinary school user can modify their own `permissions`, `roleTemplates`, or `schoolId`.
6. Audit logs (`/platform_audit_logs` and `/environments/{env}/schools/{schoolId}/audit_logs`) are strictly append-only (`update` and `delete` always denied).
7. Published report-card snapshots cannot be overwritten or silently altered without creating a controlled correction revision.
8. All document IDs are strictly validated against `^[a-zA-Z0-9_\-]+$` and bounded to `<= 128` chars.
9. All string fields enforce explicit `.size()` limits to prevent storage exhaustion.
10. Passwords and privileged service-account secrets are never stored in Firestore or client bundles.
11. Assessment records strictly enforce `schoolId` matching the parent path wildcard and prevent negative or out-of-range scores.
12. `user_school_links/{uid}` is strictly readable only by `request.auth.uid == uid` or the verified Platform Owner (PII isolation).

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated write to `/platform/settings` attempting `registrationOpen: true`.
2. Authenticated non-owner user with spoofed email claim (`email_verified: false`) attempting to approve a software release.
3. School A teacher attempting `get` or `list` on `/environments/live/schools/school_b/students`.
4. School A teacher attempting `update` on own member doc injecting `permissions: ['approve_results', 'manage_permissions']`.
5. School user registering in `/environments/live/schools/new_school` while `registrationOpen == false`.
6. Attacker writing a 200KB junk string as `{studentId}` document ID.
7. Ordinary school admin attempting `delete` on `/environments/live/schools/school_a/audit_logs/aud_1`.
8. Ordinary school admin attempting `update` on `/environments/live/schools/school_a/audit_logs/aud_1`.
9. School teacher writing shadow field `isPlatformOwner: true` onto `/environments/live/schools/school_a`.
10. School B user attempting to create an assessment inside School A using spoofed `schoolId: 'school_b'`.
11. Teacher attempting to directly overwrite a `Published` report-card snapshot in `report_cards`.
12. Authenticated user reading `/user_school_links/{otherUid}` to scrape another staff member's school mapping.
