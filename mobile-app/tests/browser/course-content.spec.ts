import { test, expect, Page } from '@playwright/test';

const client = '40faprqjpcc6q0pfkdkcrd8p5v';
const cid = '00000000-0000-0000-0000-000000000001';
const c1 = '00000000-0000-0000-0000-0000000000a1';
const c2 = '00000000-0000-0000-0000-0000000000a2';
const syllabus = '00000000-0000-4000-8000-000000000001';
const queries = '00000000-0000-4000-8000-000000000002';
const reading = '00000000-0000-4000-8000-000000000003';

async function seed(page: Page) {
  const now = Math.floor(Date.now() / 1000);
  const token = (claims: object) => `test.${Buffer.from(JSON.stringify({ sub: 'browser-qa', username: 'browser-qa', 'cognito:username': 'browser-qa', email: 'qa@example.invalid', iat: now, exp: now + 3600, ...claims })).toString('base64url')}.test`;
  await page.addInitScript(({ client, id, access }) => {
    const prefix = `CognitoIdentityServiceProvider.${client}`;
    localStorage.setItem('auth_id_token', id);
    localStorage.setItem('auth_token', access);
    localStorage.setItem(`${prefix}.LastAuthUser`, 'browser-qa');
    for (const [key, value] of Object.entries({ idToken: id, accessToken: access, refreshToken: 'synthetic-qa-refresh', clockDrift: '0' })) localStorage.setItem(`${prefix}.browser-qa.${key}`, value);
    localStorage.setItem('user_data', JSON.stringify({ id: 'browser-qa', email: 'qa@example.invalid', name: 'QA learner', user_type: 'professional', designation: 'Engineer', company: 'QA' }));
  }, { client, id: token({ token_use: 'id', aud: client }), access: token({ token_use: 'access', client_id: client }) });
}

test('imported modules group lectures with their files and downloads use a fresh private link', async ({ page }) => {
  await seed(page);
  const course = { id: cid, title: 'Imported content course', status: 'published' };
  const lecture = (id: string, title: string, sort_order: number, extra: object = {}) => ({
    id, course_id: cid, title, class_type: 'recorded', sort_order, video_status: 'ready', duration_seconds: 78,
    watched_seconds: 0, completed: false, resume_seconds: 0, access_state: 'available', ...extra,
  });
  const content = { modules: [{
    id: 'm1', title: 'Foundations',
    resources: [{ id: syllabus, filename: 'Syllabus.pdf', size_bytes: 1200 }],
    lectures: [
      { id: c1, lesson_id: 'l1', title: 'SQL basics', resources: [{ id: queries, filename: 'queries.sql', size_bytes: 300 }] },
      { id: null, lesson_id: 'l2', title: 'Reading list', resources: [{ id: reading, filename: 'Reading.pdf', size_bytes: 50 }] },
    ],
  }] };
  const linkRequests: { path: string; auth?: string }[] = [];
  await page.route('https://*.execute-api.ap-south-1.amazonaws.com/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown = [];
    if (path === '/users/me') json = { id: 'browser-qa', email: 'qa@example.invalid', name: 'QA learner', user_type: 'professional', designation: 'Engineer', company: 'QA' };
    if (path === '/me/learning') json = [course];
    if (path === `/learning/courses/${cid}`) json = {
      course,
      classes: [lecture(c1, 'SQL basics', 0), lecture(c2, 'Manual recap', 1, { access_state: 'locked' })],
      completion: { eligible: false, missing_requirements: ['recorded_lectures'], rules: { require_recorded: true }, recorded_total: 2, recorded_completed: 0, live_total: 0, live_attended: 0, exams_total: 0, exams_passed: 0, progress_percentage: 0 },
    };
    if (path === `/learning/courses/${cid}/content`) json = content;
    if (path.startsWith(`/learning/courses/${cid}/content/`)) {
      linkRequests.push({ path, auth: route.request().headers().authorization });
      json = { url: 'https://files.example.invalid/queries.sql?sig=1', filename: 'queries.sql', expires_in: 300 };
    }
    return route.fulfill({ json });
  });
  await page.route('https://files.example.invalid/**', route => route.fulfill({
    body: 'SELECT 1;', headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="queries.sql"' },
  }));
  await page.route('https://cognito-idp.*.amazonaws.com/**', route => route.abort());

  await page.goto('/');
  await page.getByRole('tab', { name: /My learning/i }).click();
  await page.getByText(course.title, { exact: true }).last().click();
  await page.setViewportSize({ width: 1280, height: 900 });

  await expect(page.getByText('Foundations', { exact: true })).toBeVisible();
  await expect(page.getByText('Module resources', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Syllabus.pdf' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Reading.pdf' })).toBeVisible();
  await expect(page.getByText('Reading list', { exact: true })).toBeVisible();
  // The manually added lecture keeps its lock state outside the imported module.
  await expect(page.getByText('More lectures', { exact: true })).toBeVisible();
  await expect(page.getByText('Locked · complete the previous lecture to unlock')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download queries.sql' }).click();
  expect((await download).suggestedFilename()).toBe('queries.sql');
  expect(linkRequests).toEqual([{ path: `/learning/courses/${cid}/content/${queries}`, auth: expect.stringMatching(/^Bearer /) }]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
});
