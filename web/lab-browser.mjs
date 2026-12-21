import { openStudio, studioCredentials, studioAuthHeader } from './studio-auth.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const settings = Object.fromEntries((await readFile('../.env', 'utf8')).trim().split(/\r?\n/).map(line => line.split(/=(.*)/s).slice(0, 2)));
const studio = `http://localhost:${settings.STUDIO_PORT}`;
const jenkins = `http://localhost:${settings.JENKINS_PORT}`;
const pluginTest = process.argv.includes('--plugins');
const job = `${jenkins}/job/studio-lab/job/releases/job/${pluginTest ? 'plugin-test' : 'parameter-demo'}`;
const authorization = `Basic ${Buffer.from(`studio:${settings.LAB_TOKEN}`).toString('base64')}`;
const request = async (path, options = {}) => fetch(path, { ...options, redirect: 'manual', headers: { authorization } });
await mkdir('../screenshots', { recursive: true });
await mkdir('../tests/fixtures', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, httpCredentials: studioCredentials(studio, settings.STUDIO_PASSWORD, settings.STUDIO_USERNAME) });
page.setDefaultTimeout(12000);
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
const shot = async name => { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: `../screenshots/${name}.png`, animations: 'disabled', fullPage: true }); };
let enabled = false;
async function enableAndLogin() {
  assert.ok([200, 302, 303].includes((await request(`${job}/enable`, { method: 'POST' })).status));
  enabled = true;
  await page.goto(`${jenkins}/login`);
  await page.locator('input[name=j_username]').fill('studio');
  await page.locator('input[name=j_password]').fill(settings.LAB_PASSWORD);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(url => !url.pathname.includes('login'));
  await page.goto(`${job}/build?delay=0sec`);
}
const parameter = name => page.locator(`div[name=parameter]:has(input[name=name][value="${name}"])`).last();
try {
  if (pluginTest) {
    await enableAndLogin();
    await parameter('MODE').locator('select').selectOption('DEV');
    await parameter('ARTIFACT').locator('option', { hasText: 'dev-a' }).waitFor({ state: 'attached' });
    await parameter('MODE').locator('select').selectOption('TAG');
    await parameter('ARTIFACT').locator('option', { hasText: 'tag-b' }).waitFor({ state: 'attached' });
    assert.equal(await parameter('ARTIFACT').locator('option', { hasText: 'dev-a' }).count(), 0);
    await parameter('FALLBACK').locator('option', { hasText: 'safe-value' }).waitFor({ state: 'attached' });
    await page.getByText('v1.2', { exact: true }).first().waitFor({ state: 'attached' });
    assert.match(await page.locator('form').filter({ hasText: 'REPO_TAG' }).innerText(), /v1\.2/);
    await shot('06-jenkins-reactive-git');
    console.log('Reactive options updated from DEV to TAG, failing script displayed the fallback, and Git Parameter rendered tag v1.2 from the local repository.');
  } else {
  await openStudio(page, studio, settings.STUDIO_PASSWORD, settings.STUDIO_USERNAME);
  await page.getByText('Saved locally').waitFor();
  await page.getByRole('button', { name: /GIT_TAG Git tag/ }).click();
  await shot('01-editor');
  await page.getByRole('button', { name: 'Edit conditions' }).click();
  await page.getByRole('heading', { name: 'Condition builder' }).waitFor();
  assert.equal(await page.getByLabel('Compare with').inputValue(), 'TAG');
  await shot('02-conditions');
  await page.getByRole('button', { name: 'Apply conditions' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.locator('dialog').getByLabel('BUILD_TYPE').selectOption('TAG');
  await page.locator('dialog').getByLabel('GIT_TAG', { exact: false }).fill('v1.2');
  await page.getByRole('button', { name: 'Check values' }).click();
  assert.match(await page.locator('dialog pre').innerText(), /"GIT_TAG": "v1\.2"/);
  assert.equal(await page.locator('dialog').getByLabel('DEV_SERVER', { exact: false }).count(), 0);
  await shot('03-preview');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  assert.equal(await page.locator('dialog').getByLabel('BUILD_TYPE').inputValue(), 'DEV');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Create job', exact: true }).click();
  const existing = await request(`${job}/config.xml`);
  await page.getByPlaceholder('team/releases/build').fill('studio-lab/releases/parameter-demo');
  if (existing.status === 200) await page.getByPlaceholder('team/releases/build').fill('studio-lab/releases/parameter-demo-review');
  await page.getByRole('button', { name: 'Review job' }).click();
  await page.getByRole('button', { name: 'Create disabled job' }).waitFor();
  await shot('04-create-job');
  if (existing.status === 404) {
    await page.getByRole('button', { name: 'Create disabled job' }).click();
    await page.getByRole('link', { name: 'Open Jenkins job' }).waitFor();
    console.log('Created Pipeline from the Studio wizard in studio-lab/releases.');
  } else {
    assert.equal(existing.status, 200);
    await page.getByRole('button', { name: 'Close dialog' }).click();
    console.log('Reusing the previously created Pipeline.');
  }
  const originalWorkspace = await (await fetch(`${studio}/api/workspace`, { headers: studioAuthHeader(settings.STUDIO_PASSWORD, settings.STUDIO_USERNAME) })).json();
  try {
    const cards = page.locator('.field-card');
    await cards.nth(3).locator('.grip').dragTo(cards.nth(1));
    assert.match(await cards.nth(1).innerText(), /GIT_BRANCH/);
    await page.getByRole('button', { name: 'Duplicate parameter' }).click();
    assert.equal(await page.getByRole('button', { name: /GIT_BRANCH_COPY Git branch/ }).count(), 1);
    await page.getByRole('button', { name: 'Delete parameter' }).click();
    assert.equal(await cards.count(), 4);
    await page.getByRole('button', { name: 'Add group' }).click();
    await page.getByRole('button', { name: /GIT_TAG Git tag/ }).click();
    await page.locator('.inspector .form-field').filter({ has: page.getByText('Group', { exact: true }) }).locator('select').selectOption('New group');
    assert.match(await page.locator('.group').nth(1).innerText(), /GIT_TAG/);
    await page.getByRole('button', { name: 'Dependencies', exact: true }).click();
    assert.equal(await page.locator('.edge').count(), 3);
    await page.getByText('Saved locally').waitFor();
    console.log('Canvas drag reorder, duplicate, delete, group assignment and dependency view passed.');
  } finally {
    await page.goto('about:blank');
    const restored = await fetch(`${studio}/api/workspace`, { method: 'PUT', headers: { ...studioAuthHeader(settings.STUDIO_PASSWORD, settings.STUDIO_USERNAME), 'content-type': 'application/json' }, body: JSON.stringify(originalWorkspace) });
    assert.equal(restored.status, 200);
  }
  const config = await request(`${job}/config.xml`);
  assert.equal(config.status, 200);
  const fixture = await config.text();
  assert.match(fixture, /<disabled>true<\/disabled>/);
  assert.match(fixture, /<referencedParameters>BUILD_TYPE<\/referencedParameters>/);
  assert.match(fixture, /<sandbox>true<\/sandbox>/);
  assert.match(fixture, /<secureFallbackScript(?:\s|>)/);
  await writeFile('../tests/fixtures/jenkins-parameter-demo.xml', fixture);
  await enableAndLogin();
  await parameter('BUILD_TYPE').locator('select').selectOption('DEV');
  await parameter('DEV_SERVER').locator('input[name=value]:not([type=hidden])').waitFor();
  await parameter('BUILD_TYPE').locator('select').selectOption('BRANCH');
  await parameter('GIT_BRANCH').locator('input[name=value]:not([type=hidden])').waitFor();
  await parameter('BUILD_TYPE').locator('select').selectOption('TAG');
  await parameter('GIT_TAG').locator('input[name=value]:not([type=hidden])').fill('v1.2');
  await parameter('DEV_SERVER').locator('input[name=value]:not([type=hidden])').waitFor({ state: 'detached' });
  assert.equal(await parameter('GIT_BRANCH').locator('input[name=value]:not([type=hidden])').count(), 0);
  const labels = {};
  for (const key of ['DEV_SERVER', 'GIT_BRANCH']) labels[key] = await page.getByText(key, { exact: true }).first().isVisible();
  assert.deepEqual(labels, { DEV_SERVER: true, GIT_BRANCH: true });
  await shot('05-jenkins-build-parameters');
  const nextBuildNumber = (await (await request(`${job}/api/json?tree=nextBuildNumber`)).json()).nextBuildNumber;
  const submitted = page.waitForResponse(response => response.request().method() === 'POST' && /\/build(?:\?|$)/.test(response.url()));
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  assert.ok((await submitted).status() < 400);
  let build;
  for (let i = 0; i < 45; i++) {
    const response = await request(`${job}/${nextBuildNumber}/api/json`);
    if (response.ok) {
      const candidate = await response.json();
      const params = candidate.actions.flatMap(action => action.parameters || []);
      if (params.some(p => p.name === 'GIT_TAG' && p.value === 'v1.2') && !candidate.building) { build = candidate; break; }
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.ok(build, 'Jenkins accepted TAG/v1.2 and completed the build');
  assert.equal(build.result, 'SUCCESS');
  const values = Object.fromEntries(build.actions.flatMap(action => action.parameters || []).map(p => [p.name, p.value]));
  assert.deepEqual(values, { BUILD_TYPE: 'TAG', DEV_SERVER: '', GIT_TAG: 'v1.2', GIT_BRANCH: '' });
  assert.deepEqual(pageErrors, []);
  const result = { build: build.number, result: build.result, labelsVisibleWhenHidden: labels, submittedValues: values };
  await writeFile('../tests/fixtures/jenkins-build-observation.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  await page.screenshot({ path: '../.local/browser-failure.png', fullPage: true }).catch(() => {});
  console.error(`Browser check failed on ${page.url()}`);
  throw error;
} finally {
  if (enabled) await request(`${job}/disable`, { method: 'POST' });
  await browser.close();
}
