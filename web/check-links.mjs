import { openStudio, studioCredentials } from './studio-auth.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const env = Object.fromEntries(
  (await readFile('../.env', 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split('=')),
);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 990 }, httpCredentials: studioCredentials('http://localhost:' + env.STUDIO_PORT, env.STUDIO_PASSWORD, env.STUDIO_USERNAME) });
page.setDefaultTimeout(6500);
page.on('pageerror', (e) => console.error(e.message));
const btn = (name) => page.getByRole('button', { name, exact: true });
const card = (i) => page.locator('.field-card').nth(i);
const drag = (a, b) => card(a).locator('.link-handle').dragTo(card(b));
const base = 'http://localhost:' + env.JENKINS_PORT;
const job = base + '/job/studio-lab/job/releases/job/canvas-links/';
const call = (path, method = 'GET') =>
  fetch(job + path, {
    method,
    redirect: 'manual',
    headers: { authorization: 'Basic ' + Buffer.from('studio:' + env.LAB_TOKEN).toString('base64') },
  });
let enabled = false;
try {
  await page.route('**/api/workspace', (r) =>
    r.request().method() === 'PUT' ? r.fulfill({ json: { saved: true } }) : r.continue(),
  );
  await openStudio(page, 'http://localhost:' + env.STUDIO_PORT, env.STUDIO_PASSWORD, env.STUDIO_USERNAME);
  await page.getByText('Saved locally').waitFor();
  await btn('New design').click();
  await btn('Start empty').click();
  await page.locator('.parameter-type-picker > summary').click();
  await page.getByText(/types detected in Jenkins/).waitFor();
  await btn('Choice').dragTo(page.locator('.dropzone'));
  await page.getByLabel('Parameter name').fill('ENVIRONMENT');
  await page.getByLabel('Options').fill('Dev\nProduction');
  await btn('Choice').click();
  await page.getByLabel('Parameter name').fill('REGION');
  await drag(0, 1);
  await btn('Production').click();
  await page.getByLabel('Action value').fill('North,South');
  await btn('Apply conditions').click();
  await btn('String').click();
  await page.getByLabel('Parameter name').fill('COMMENT');
  await drag(0, 2);
  await btn('Production').click();
  await btn('Add comparison').click();
  await page.getByLabel('Source parameter').last().selectOption('REGION');
  await page.getByLabel('Compare with').last().fill('North');
  await page.screenshot({ path: '../screenshots/08-linked-rules.png' });
  await btn('Apply conditions').click();
  await drag(2, 0);
  await btn('Apply conditions').click();
  await page.getByText(/Dependency cycle/).waitFor();
  await btn('Cancel').click();
  await btn('Preview').click();
  await page.locator('dialog').getByLabel('ENVIRONMENT').selectOption('Production');
  await page.locator('dialog').getByLabel('COMMENT').fill('hello');
  await page.locator('dialog').getByLabel('REGION').selectOption('South');
  assert.equal(await page.locator('dialog').getByLabel('COMMENT').count(), 0);
  await btn('Close dialog').click();
  console.log('Multi-source conditions, choice refresh and cycle rejection passed');
  await page.screenshot({ path: '../screenshots/09-linked-canvas.png' });
  if ((await call('config.xml')).status === 404) {
    await btn('Create job').click();
    await page.getByPlaceholder('team/releases/build').fill('studio-lab/releases/canvas-links');
    await btn('Review job').click();
    await btn('Create disabled job').click();
    await page.getByText('Open Jenkins job').waitFor();
  }
  assert.ok((await call('enable', 'POST')).status < 400);
  enabled = true;
  await page.goto(base + '/login');
  await page.locator('input[name=j_username]').fill('studio');
  await page.locator('input[name=j_password]').fill(env.LAB_PASSWORD);
  await page.locator('button[type=submit]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'));
  await page.goto(job + 'build?delay=0sec');
  const param = (n) =>
    page.locator('div[name=parameter]:has(input[name=name][value="' + n + '"])').last();
  await param('ENVIRONMENT').locator('select').selectOption('Production');
  const region = param('REGION').locator('select');
  await region.selectOption('North');
  const note = param('COMMENT').locator('input[name=value]:not([type=hidden])');
  await note.fill('hello');
  await region.selectOption('South');
  await note.waitFor({ state: 'detached' });
  console.log('Jenkins cascading choices and multi-source text field passed');
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-700));
  throw e;
} finally {
  if (enabled) await call('disable', 'POST');
  await browser.close();
}
