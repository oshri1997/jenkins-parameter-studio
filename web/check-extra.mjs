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
const job = base + '/job/studio-lab/job/releases/job/studio-extra-types/';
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

  await page.getByLabel('Appearance').selectOption('dark');
  await page.reload();
  await page.getByText('Saved locally').waitFor();
  assert.equal(await page.getByLabel('Appearance').inputValue(), 'dark');

  await page.getByRole('button', { name: /Connections ·/ }).click();
  await btn('Test connection').click();
  await page.getByPlaceholder('Find a plugin').fill('extensible');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Export all plugins/ }).click();
  const plugins = JSON.parse(await readFile(await (await download).path(), 'utf8')).plugins;
  assert.ok(
    plugins.length >= 67 &&
      plugins.every((p) => Object.keys(p).sort().join() === 'active,enabled,shortName,version'),
  );
  await btn('Close dialog').click();
  await btn('New design').click();
  await btn('Start empty').click();
  await page.locator('.parameter-type-picker > summary').click();
  await page.getByText(/types detected in Jenkins/).waitFor();
  assert.equal(await page.locator('.library-item small').count(), 0);
  await btn('Parameter Separator').click();
  await page.getByLabel('Section title').fill('Release inputs');
  await btn('Extensible Choice').click();
  await page.getByLabel('Options').fill('Blue\nGreen');
  await btn('Run Parameter').click();
  await page.getByLabel('Source job').fill('studio-lab/releases/parameter-demo');
  await btn('List Git Branches').click();
  await page.getByPlaceholder('https://git.example.com/team/repo.git').fill('git://127.0.0.1/demo.git');
  await page.getByLabel('Git selector').selectOption('PT_BRANCH_TAG');
  await btn('Multiselect Parameter').click();
  await page.getByLabel('Path 2 level 2').fill('North');
  await page.screenshot({ path: '../screenshots/12-extra-editor.png' });
  await btn('Preview').click();
  const d = page.locator('dialog');
  await d.getByLabel('Environment').selectOption('Prod');
  assert.equal(await d.getByLabel('Region').inputValue(), 'South');
  await btn('Close dialog').click();
  console.log('Inventory export, editors and multiselect preview passed');
  if ((await call('config.xml')).status === 404) {
    await btn('Create job').click();
    await page.getByPlaceholder('team/releases/build').fill('studio-lab/releases/studio-extra-types');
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

  await page.getByText('Release inputs', { exact: true }).first().waitFor();
  await page
    .locator('option')
    .filter({ hasText: 'feature/demo' })
    .first()
    .waitFor({ state: 'attached' });
  const choices = page.locator('select').filter({ has: page.locator('option', { hasText: 'Green' }) });
  await choices.selectOption({ label: 'Green' });
  assert.ok((await page.locator('select[name=runId] option').count()) > 0);
  const branches = page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: 'feature/demo' }) });
  assert.deepEqual((await branches.locator('option').allTextContents()).sort(), [
    'feature/demo',
    'main',
    'v1.2',
  ]);
  await branches.selectOption({ label: 'feature/demo' });
  await page.locator('select[name=ENV]').selectOption({ label: 'Prod' });
  await page.locator('select[name=REGION] option', { hasText: 'South' }).waitFor({ state: 'attached' });
  assert.deepEqual(await page.locator('select[name=REGION] option').allTextContents(), ['South']);
  console.log('All five Jenkins controls passed');
  await page.screenshot({ path: '../screenshots/13-extra-jenkins.png', fullPage: true });
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-700));
  throw e;
} finally {
  if (enabled) await call('disable', 'POST');
  await browser.close();
}
