import { test, expect, Page } from '@playwright/test';
import { pick } from './select';

const cid = '00000000-0000-0000-0000-000000000009';
const base = process.env.QA_ADMIN_URL || 'http://localhost:3100';

async function signIn(page: Page) {
  const payload = Buffer.from(JSON.stringify({ token_use: 'id', sub: 'test-admin', 'cognito:groups': ['Admins'], exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  await page.addInitScript(token => localStorage.setItem('auth_id_token', token), `test.${payload}.test`);
}

test('new draft course is priced from the course form', async ({ page }) => {
  await signIn(page);
  const calls: { method: string; path: string; body: unknown }[] = [];
  await page.route('https://*.execute-api.ap-south-1.amazonaws.com/**', async route => {
    const req = route.request(); const path = new URL(req.url()).pathname; let json: unknown = [];
    if (req.method() !== 'GET') calls.push({ method: req.method(), path, body: req.postDataJSON() });
    if (path === '/courses' && req.method() === 'POST') json = { id: cid, title: 'Pricing QA' };
    if (path === `/admin/billing/courses/${cid}`) json = { id: cid };
    if (path === `/courses/${cid}`) json = { id: cid, title: 'Pricing QA', status: 'draft' };
    await route.fulfill({ json });
  });
  await page.goto(`${base}/dashboard/courses/new`);

  await page.getByPlaceholder('Course or program title').fill('Pricing QA');
  const pricing = page.getByRole('region', { name: 'Pricing' });
  await pricing.getByLabel('Price (₹)').fill('4999.50');
  await pricing.getByLabel('Discount (%)').fill('10');
  // 499950 paise − 10% (49995) = 449955 paise.
  await expect(pricing.getByText('₹4,499.55')).toBeVisible();

  await pricing.getByLabel('Price (₹)').fill('49.999');
  await expect(pricing.getByText('Use rupees with up to two decimals')).toBeVisible();
  await pricing.getByLabel('Price (₹)').fill('4999.50');

  await page.getByRole('button', { name: 'Create course' }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/courses/${cid}$`));
  expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['POST /courses', `PUT /admin/billing/courses/${cid}`]);
  expect(calls[1].body).toEqual({ marked_price_paise: 499950, discount_percentage: '10' });
});

test('publishing at ₹0 asks first, and an unchanged price is not re-sent', async ({ page }) => {
  await signIn(page);
  const writes: string[] = [];
  await page.route('https://*.execute-api.ap-south-1.amazonaws.com/**', async route => {
    const req = route.request(); const path = new URL(req.url()).pathname; let json: unknown = [];
    if (req.method() !== 'GET') writes.push(`${req.method()} ${path}`);
    if (path === `/courses/${cid}`) json = { id: cid, title: 'Free QA', status: 'draft' };
    if (path === '/admin/billing/courses') json = [{ id: cid, title: 'Free QA', status: 'draft', marked_price_paise: 0, discount_percentage: 0, discount_paise: 0, total_paise: 0, currency: 'INR' }];
    await route.fulfill({ json });
  });
  await page.goto(`${base}/dashboard/courses/${cid}/edit`);
  const pricing = page.getByRole('region', { name: 'Pricing' });
  await expect(pricing.getByLabel('Price (₹)')).toHaveValue('0');
  await expect(pricing.getByText('Free', { exact: true })).toBeVisible();

  // Sections are labelled regions, and the form never scrolls sideways on a phone.
  for (const name of ['Basics', 'Key facts', 'Curriculum', 'Schedule', 'Audience & outcomes', 'Certificate'])
    await expect(page.getByRole('region', { name })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
  await page.setViewportSize({ width: 1280, height: 900 });

  await pick(page.getByLabel('Course status'), 'published');
  await expect(pricing.getByText('Published at ₹0: any student can enrol for free.')).toBeVisible();

  let dialog = '';
  page.once('dialog', d => { dialog = d.message(); void d.dismiss(); });
  await page.getByRole('button', { name: 'Save changes' }).click();
  expect(dialog).toContain('FREE');
  expect(writes).toEqual([]);

  page.once('dialog', d => void d.accept());
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/courses/${cid}$`));
  expect(writes).toEqual([`PUT /courses/${cid}`]);
});
