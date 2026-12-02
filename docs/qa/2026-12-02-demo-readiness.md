# CEO demo readiness — 2 December 2026

Assessment performed on 1 December 2026. This is readiness for a guided web demonstration, not certification that every product feature or future load level is ready.

## Verified scope

- Live public website, privacy page and both portal login pages returned HTTP 200 with no browser page errors.
- Live Admin browsing covered overview, Learning Studio, courses, onboarding, batches, fees, payments ledger, Programme+, events, polls, materials, analytics, users, staff and launch readiness. The checked pages produced no API errors or page crashes.
- A synthetic learner completed a real Cognito sign-in and opened Home, My learning, catalogue, events, a course workspace, protected video and Programme+. The mobile viewport had no horizontal page overflow.
- Real private S3 uploads, browser multipart/CORS, missing-file rejection, manifest conflicts, idempotent/concurrent import publication, enrolled resource download, unenrolled denial, CloudFront MP4 range delivery and the email watermark response passed against production using temporary QA data.
- Authenticated API sampling covered onboarding, fee ledger, batches, Programme+ sessions/jobs/deliveries and learner learning/purchases/inbox/certificates. Fifteen authenticated endpoint/role combinations returned HTTP 200 for three samples each. Their sample medians ranged from 98 to 128 ms before final release alignment. Unauthenticated `/courses` and `/events` correctly returned HTTP 401.
- Local checks: 334 backend tests, 12 student resilience tests, 34 student browser tests and 32 focused Admin browser tests passed. The intermittent job-publisher regression passed three consecutive reruns after synchronizing the loading state during section changes.
- Long-recording live tests that require their original 23-minute fixture were not run under that fixture. Separate real-video browser/API checks covered the temporary recording. Simulated browser gateway tests cover capture, authorization-only, dismissal, gateway errors and Programme+ failure. No real payment was charged, refunded or settled during this assessment.

## Backend and database observations

CloudWatch window: 30 November 2026 12:31 UTC through 1 December 2026 12:31 UTC, Mumbai production Lambda resources. Reporting functions had zero Lambda Errors and no throttles in the queried data. Some idle functions had no datapoints, which is not proof of a successful invocation. The two matching error-level log lines came from one intentional import-ID conflict in QA, not an unhandled Lambda failure.

RDS was available with seven-day backup retention. In that window CPU peaked at 8.42%, connections at 11, free storage stayed above 17 GiB and freeable memory stayed above 156 MiB. Current database size was approximately 14.6 MB. No invalid indexes or blocked sessions appeared in the audit.

Five representative read-only EXPLAIN ANALYZE queries completed in 0.019–0.041 ms on the current small dataset. Existing indexes cover enrollment, ordered class, enquiry quote and content-resource lookups. PostgreSQL appropriately chose sequential scans for some tiny tables. No speculative extra indexes or instance resizing were applied. These results do not establish performance under a large concurrent workload.

## Corrections in this release

1. Align the live student web export with the latest merged provider-lock frontend.
2. Align the live Learning Lambda's handler, payment and billing modules with the already merged Programme+/provider-lock backend. Keep provider enablement, secrets and payment mode unchanged.
3. Replace the readiness endpoint's hardcoded `demo_only` response and the UI's stale demo-only instruction with actual provider/configuration status. Expose no secrets.
4. Set Programme+ loading state in the same section-change update so the editor action cannot briefly enable before its data-loading effect runs.

## Limits to disclose in the demo

- GST work remains in open PR #69. Do not describe the current receipt as an approved GST tax invoice or claim that 18% GST has shipped.
- The course ZIP-import APIs are deployed. The `main` Admin ZIP button still says preview only. Gayatri must connect publishing and the student resource outline using the handoff document. Demonstrate existing single-lecture upload and playback instead of claiming that the full ZIP UI works.
- Several Programme+ student cards currently link to website pages. Demonstrate the staff backend/workspace where verified, and describe remaining student screens as integration work.
- AI CV/interview services remain deferred to the external-provider decision.
- Native push lacks the Expo/EAS project setup. Email/in-app paths are separate; do not promise native-device notification delivery.
- Native checkout PR #93 and learner-ID PR #89 remain separate unmerged changes at assessment time.
- The current catalogue contains courses without classes. Select a prepared course for the demo. Content readiness is a course-by-course task.
- Real card/UPI failure, refund and settlement need a separately authorized gateway acceptance run. Do not create fictitious live cash/bank receipts during the presentation.

## Programme+ policy correction

The CEO confirmed on 1 December that Programme+ requires a separate verified payment. Inspection found the old included-access entitlement helper could create credits from course enrolment alone. Paid mode now requires a captured, unrefunded Programme+ order with a provider payment reference. The default and Terraform setting are paid mode. This also blocks a legacy active entitlement from bypassing purchase.

Tests explicitly cover unpaid and failed attempts, legacy entitlement bypass, successful capture, duplicate capture, partial/full refund, preservation of course access, first-purchase quotas and administrator suspension. The historical regression fixtures explicitly select included compatibility mode; the paid-policy integration cases select the production policy.

## Suggested live walkthrough

1. Open the website and Student login. Use separate browser profiles for staff and student.
2. Admin: Student onboarding, search a permitted QA lead, show follow-up, account and quote steps.
3. Batches & trainers: choose a course, show ID, trainers and roster. Avoid transferring a real learner.
4. Learning Studio: open an approved course, show its recordings and assessment controls.
5. Student: My learning, open that course, show protected playback, email watermark, seek and 2×.
6. Admin: Payments ledger, filter a permitted record, explain instalments and verified access. Show failure handling through prepared browser-test evidence instead of attempting an unapproved charge.
7. Programme+: staff scheduling, jobs and communications. State which student modules remain to be wired.
8. Close with verified scope, pending decisions and owners. Keep screenshots available if network or login interrupts the demo.

Frontend handoff: https://github.com/AI4Impact-New/SimpleApp-Event/blob/main/docs/AI4Impact-Gayatri-Frontend-Backend-Handoff.md
