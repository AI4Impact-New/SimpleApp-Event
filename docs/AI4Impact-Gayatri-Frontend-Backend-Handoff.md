# Gayatri handoff: course ZIP imports

## What this release fixes

The `PUT /admin/courses/{course_id}/content-imports/{import_id}` 404 was a missing backend deployment. This release adds staging, private file uploads, transactional publication, learner outlines and protected resource downloads. It applies migration `026_course_content_import.sql`. It does not change the student frontend or its Amplify deployment method.

The original PR #77 was closed without merging. Use this document on `main` after the replacement PR merges; do not treat the old commit link as evidence of deployment.

## Frontend checklist

1. In Admin Learning Studio, parse the ZIP locally. Let staff review titles, order and attachments before uploading. Never send the ZIP itself to the API.
2. Generate one import UUID and a different UUID for every file. Keep the reviewed manifest and IDs stable during retries. Each changed outline requires a new import UUID. Disable duplicate publish clicks.
3. Stage the manifest using PUT below. Upload the returned files directly to S3 with multipart FormData. Append every returned field unchanged, then append `file` last. Do not send the API bearer token to S3 or manually set the multipart Content-Type boundary.
4. Publish using POST below only after all files upload. On success refetch the existing course-class list and the content outline. Do not create the same lectures separately using the manual class endpoint.
5. Keep the import UUID if the publish response is lost: retrying returns success without creating duplicate content. Staging the same manifest refreshes upload forms for 15 minutes. Clear local uploaded-file flags on a verification conflict so the relevant files can be uploaded again. Show the API error message and a retry action, preserving the draft.
6. Student course workspace: fetch the new outline below. It supplements the existing classes/progress endpoints. Use each lecture's `id` to match its existing video player and progress data. An `id: null` lecture contains resources only and must not render an empty video player. Module resources appear separately. Courses without imports return an empty modules array; continue rendering their existing classes.
7. Request a fresh download URL on each resource click, then open it. Never cache it as a permanent public URL. Course access is checked by the server. Existing protected playback and per-lecture access-window rules still apply to videos.

Limits: 40 files per import; MP4 videos up to 2 GiB with a positive integer duration in seconds (maximum 12 hours); other resources up to 100 MiB. File sizes must be exact bytes. Filenames must be plain filenames, without paths. File IDs must be unique. At most 40 modules and 40 lectures per module. Empty modules/lectures are rejected.

## Requests and responses

Use the existing API base URL and the signed-in user's bearer ID token. Export values locally; never paste tokens into chat or commit them.

```bash
export API=https://ke8dywmhil.execute-api.ap-south-1.amazonaws.com
# ADMIN_TOKEN, STUDENT_TOKEN, COURSE_ID, IMPORT_ID and RESOURCE_ID are local values.
curl --fail-with-body -X PUT "$API/admin/courses/$COURSE_ID/content-imports/$IMPORT_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  --data-binary @manifest.json
```

Example `manifest.json` (replace IDs, sizes and duration with actual values):

```json
{
  "modules": [{
    "title": "Foundations",
    "resources": [{"id":"00000000-0000-4000-8000-000000000001","name":"Syllabus.pdf","size":1200}],
    "lectures": [{
      "title":"SQL basics",
      "video":{"id":"00000000-0000-4000-8000-000000000002","name":"SQL basics.mp4","size":540000,"duration_seconds":78},
      "resources":[{"id":"00000000-0000-4000-8000-000000000003","name":"Exercises.sql","size":400}]
    }]
  }]
}
```

Response: `{"status":"uploading","uploads":[{"id":"file UUID","url":"private presigned S3 POST URL","fields":{"key":"...","Content-Type":"video/mp4","...":"..."}}]}`. Treat URLs and fields as opaque temporary credentials. Already-published imports return `{"status":"published","uploads":[]}`.

```ts
const form = new FormData();
Object.entries(upload.fields).forEach(([key, value]) => form.append(key, value));
form.append('file', fileBlob, filename);
const response = await fetch(upload.url, { method: 'POST', body: form });
if (!response.ok) throw new Error(`Upload failed: ${filename}`);
```

Equivalent curl for each file: `curl --fail-with-body -X POST "$UPLOAD_URL" -F 'key=<returned key>' -F 'Content-Type=<returned MIME>' ... -F 'file=@/path/to/file'` — include ALL returned fields, including signature, policy and security token.

```bash
curl --fail-with-body -X POST "$API/admin/courses/$COURSE_ID/content-imports/$IMPORT_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{}'
# {"status":"published"}

curl --fail-with-body "$API/learning/courses/$COURSE_ID/content" \
  -H "Authorization: Bearer $STUDENT_TOKEN"
# {"modules":[{"title":"Foundations","resources":[...],"lectures":[{"id":"class UUID","title":"SQL basics","sort_order":0,"resources":[...]}]}]}
# Resource objects include id, import_id, class_id, module_index, lecture_index, filename, size_bytes.

curl --fail-with-body "$API/learning/courses/$COURSE_ID/content/$RESOURCE_ID" \
  -H "Authorization: Bearer $STUDENT_TOKEN"
# {"url":"temporary signed download URL","expires_in":300}
```

## Error handling

| Status | Meaning and UI action |
| --- | --- |
| 400 | Invalid metadata, UUID, size, extension or filename. Correct the draft. |
| 401 | Sign in again. |
| 403 | Admin-only write, or learner lacks course access. Do not retry as a different user automatically. |
| 404 | Course/import/resource does not exist, or course is archived for writing. Check the IDs. |
| 409 | Import ID reused with a different manifest, or missing/wrong-size/wrong-type uploaded file. Preserve the draft and explain which file needs re-upload. |
| 5xx/network error | Preserve import/file IDs; retry the same operation. Never mark content published locally without server confirmation. |

## Acceptance paths

- Admin: MP4 + module PDF + lecture notes; stage, upload, publish, reload; each lecture appears exactly once in the reviewed order.
- Reject empty/invalid manifests, duplicate IDs, path-like filenames, non-MP4 recordings and oversized files.
- Missing file blocks publication; retry after uploading succeeds. Lost response / concurrent publish does not duplicate content.
- Learner: enrolled account sees outline and downloads; unenrolled account is denied; missing resource returns 404; empty legacy course still renders its existing classes.
- Playback: existing moving email watermark, short-lived playback URLs and progress remain on the existing player APIs.
- Mobile: clear progress text, disabled busy buttons, visible errors and retry without losing the reviewed outline.

## Operations

Student Amplify is a manual-upload app, not Git-connected. AWS permissions alone do not create a Git rebuild button. From a clean approved checkout, build `mobile-app` and use `scripts/deploy_student_portal.py --profile <your AWS profile> --region ap-south-1 --app-id d26ztc5gxt79re --wait`. The last student release is a separate deployment from this backend release.

Unpublished uploads currently have no automatic cleanup job. Retention/cleanup and storage monitoring are a separate operational follow-up. Do not add a blanket S3 expiry rule over published course content.


## Programme+ payment policy (CEO confirmation, 1 December 2026)

Programme+ requires a separate captured, server-verified payment. Course enrolment alone does not unlock credits, bookings or career services. The production default is `PROGRAMME_REQUIRE_PAID=true`; Terraform explicitly preserves that setting. The historical included-access mode remains only for compatibility testing unless a later business decision changes it.

- Use the existing `POST /billing/orders` checkout flow with `{"course_id":"<enrolled course UUID>","product_type":"programme_plus","request_id":"<stable retry UUID>","provider":"razorpay"}`. The server sets the amount. Never send a price or mark the add-on paid from frontend state.
- Complete the existing `/billing/orders/{id}/checkout`, `/verify` and `/reconcile` flow. Only captured and verified payment grants access. Pending, authorized, failed or cancelled attempts do not.
- `GET /programme/courses/{id}/entitlement` returns HTTP 403 before payment. Show the Programme+ purchase action, not a free enrolment workaround. A legacy active entitlement without a matching verified purchase also returns 403.
- After success, refetch purchases, entitlement and Programme data. A first paid purchase includes five handholding credits. Existing greater staff-approved balances are preserved. Duplicate callbacks must not replenish consumed credits or undo an administrator's suspension.
- Full refund removes add-on access while preserving the course enrolment. Partial refunds retain access while a paid amount remains, subject to administrator suspension or expiry.
- Assigned educators and Admins keep staff workspace access independently of buying the student add-on. AI credits remain non-functional until the external AI integration is enabled.

A new actual card/UPI purchase and settlement were not part of the demo readiness sweep. Gateway failure UI uses controlled browser simulations; captured fulfilment and refund tests use isolated PostgreSQL.
