import { openStudio, studioCredentials, studioAuthHeader } from './studio-auth.mjs';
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

const lab = 'http://127.0.0.1:' + env.JENKINS_PORT;
const studio = 'http://127.0.0.1:' + env.STUDIO_PORT;
const parent = '/job/studio-lab';
const child = parent + '/job/releases';
const key = crypto.randomUUID();
const dummy = 'dummy-' + crypto.randomUUID();
const created = [];
const post = (path, body) =>
  fetch(lab + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      authorization: 'Basic ' + Buffer.from('studio:' + env.LAB_TOKEN).toString('base64'),
      'Content-Type': 'application/xml',
    },
    body,
  });
try {
  for (const [folder, id] of [
    [parent, 'parent-' + key],
    [child, 'child-' + key],
  ]) {
    const store = folder + '/credentials/store/folder/domain/_/';
    const r = await post(
      store + 'createCredentials',
      '<org.jenkinsci.plugins.plaincredentials.impl.StringCredentialsImpl><scope>GLOBAL</scope><id>' +
        id +
        '</id><secret>' +
        dummy +
        '</secret></org.jenkinsci.plugins.plaincredentials.impl.StringCredentialsImpl>',
    );
    assert.equal(r.status, 200);
    created.push(store + 'credential/' + id + '/doDelete');
  }
  const ids = async (folder) => {
    const r = await fetch(studio + '/api/jenkins/folder-credentials?folder=' + folder, {
      headers: studioAuthHeader(env.STUDIO_PASSWORD, env.STUDIO_USERNAME),
    });
    assert.ok(r.ok);
    const data = await r.json();
    assert.ok(!JSON.stringify(data).includes(dummy));
    return data.credentials
      .map((c) => c.id)
      .filter((id) => id.endsWith(key))
      .sort();
  };
  assert.deepEqual(await ids('studio-lab/releases'), ['child-' + key, 'parent-' + key]);
  assert.deepEqual(await ids('studio-lab'), ['parent-' + key]);
  assert.deepEqual(await ids('studio-lab/other'), ['parent-' + key]);
  await page.route('**/api/workspace', (r) =>
    r.request().method() === 'PUT' ? r.fulfill({ json: { saved: true } }) : r.continue(),
  );
  await openStudio(page, 'http://localhost:' + env.STUDIO_PORT, env.STUDIO_PASSWORD, env.STUDIO_USERNAME);
  await page.getByText('Saved locally').waitFor();

  await page.getByLabel('Appearance').selectOption('dark');
  await page.reload();
  await page.getByText('Saved locally').waitFor();
  assert.equal(await page.getByLabel('Appearance').inputValue(), 'dark');
  await btn('New design').click();
  await btn('Start empty').click();
  await page.locator('.parameter-type-picker > summary').click();

  await btn('Credentials').click();
  await page.getByLabel('Parameter name').fill('ARTIFACTORY_READ');
  await btn('Create job').click();
  const path = page.getByPlaceholder('team/releases/build');
  await path.fill('studio-lab/releases/permission-test-' + key);
  await btn('Load folder IDs').click();
  await page.getByLabel('ARTIFACTORY_READ · folder IDs').selectOption('parent-' + key);
  const input = page.getByLabel(/ARTIFACTORY_READ · default credential ID/);
  assert.equal(await input.inputValue(), 'parent-' + key);
  await path.fill('studio-lab/permission-test-' + key);
  assert.equal(await input.inputValue(), '');
  await btn('Load folder IDs').click();
  await page.getByLabel('ARTIFACTORY_READ · folder IDs').selectOption('parent-' + key);
  const req = page.waitForRequest((r) => r.url().endsWith('/jenkins/review'));
  await btn('Review job').click();
  const body = (await req).postDataJSON();
  assert.equal(body.parameters[0].default, 'parent-' + key);
  await btn('Create disabled job').waitFor();
  console.log('Folder scope, inheritance, ID-only response, path reset and wizard review passed.');
} finally {
  await browser.close();
  for (const path of created) assert.ok((await post(path)).status < 400);
}
