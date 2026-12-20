import { studioCredentials } from './studio-auth.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
try {
  const studioUrl = process.env.STUDIO_URL || 'http://127.0.0.1:8085';
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    httpCredentials: studioCredentials(studioUrl),
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const param = (name, type, fields = {}) => ({
    id: name,
    name,
    type,
    description: '',
    default: '',
    options: [],
    refs: [],
    rules: [],
    ...fields,
  });
  const condition = (action, value, buildType) => ({
    action,
    value,
    join: 'AND',
    tests: [{ field: 'BUILD_TYPE', op: 'eq', value: buildType }],
  });
  const parameters = [
    param('BUILD_TYPE', 'Choice', { options: ['TAG', 'DEV'], default: 'DEV' }),
    param('DEV_SERVER', 'String', { rules: [condition('show', '', 'DEV')] }),
    param('GIT_REF', 'Git Parameter', { gitType: 'PT_BRANCH_TAG', description: 'Pick a ref.' }),
    param('REGION', 'Choice', { options: ['local'], rules: [condition('options', 'us,eu', 'TAG')] }),
    param('CONNECT', 'Boolean', { rules: [condition('hide', '', 'TAG')] }),
    param('FEATURE_FLAGS', 'Extended Choice', { choiceType: 'PT_CHECKBOX', options: ['lint', 'test'] }),
  ];
  await page.route('**/api/workspace', (r) =>
    r.fulfill({ json: { title: 'test-v1', parameters, groups: [] } }),
  );
  await page.route('**/api/profiles', (r) =>
    r.fulfill({ json: [{ id: 1, name: 'Lab', url: 'https://example.org', username: 'test' }] }),
  );
  await page.route('**/api/jenkins/jobs?*', (r) =>
    r.fulfill({
      json: new URL(r.request().url()).searchParams.get('path')
        ? []
        : [
            { name: 'team', path: 'team', folder: true, regularFolder: true },
            { name: 'org', path: 'org', folder: true, regularFolder: false },
          ],
    }),
  );
  await page.route('**/api/jenkins/review', (r) =>
    r.fulfill({
      json: {
        warnings: [],
        compatibility: {
          server: 'Lab',
          url: 'https://example.org',
          available: true,
          checks: [],
          unknown: [],
          blocked: [],
        },
      },
    }),
  );
  await page.goto(studioUrl);
  await page.getByText('Saved locally').waitFor();
  const items = page
    .locator('.library-section')
    .filter({ hasText: 'Extended & integration parameters' })
    .locator('.library-item');
  assert.equal(await items.count(), 16);
  for (const item of await items.all()) await item.click();
  await button('Preview').click();
  await page.locator('input[type=password]').fill('private-test-value');
  const payload = await page.locator('aside pre').innerText();
  assert.ok(payload.includes('••••••') && !payload.includes('private-test-value'));
  const dialog = page.locator('dialog');
  const buildType = dialog.getByLabel('BUILD_TYPE');
  assert.equal(await buildType.inputValue(), 'DEV');
  assert.equal(await dialog.getByLabel('DEV_SERVER').count(), 1);
  await buildType.selectOption('TAG');
  assert.equal(await dialog.getByLabel('DEV_SERVER').count(), 0);
  await dialog.getByLabel('REGION').selectOption('eu');
  await dialog.getByLabel(/GIT_REF/).fill('v2.0');
  assert.match(await dialog.getByText('Pick a ref.').innerText(), /Pick a ref/);
  await dialog.getByRole('group', { name: 'FEATURE_FLAGS' }).getByLabel('lint').check();
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(JSON.parse(await dialog.locator('aside pre').innerText())).filter(([key]) =>
        ['GIT_REF', 'FEATURE_FLAGS', 'REGION', 'CONNECT'].includes(key),
      ),
    ),
    { GIT_REF: 'v2.0', FEATURE_FLAGS: 'lint', REGION: 'eu', CONNECT: false },
  );
  await dialog.getByLabel('Include Studio-only conditions').check();
  assert.equal(await dialog.getByLabel('CONNECT').count(), 0);
  await dialog.getByLabel('Include Studio-only conditions').uncheck();
  assert.equal(await dialog.getByLabel('CONNECT').count(), 1);
  await button('Simulate build').click();
  await dialog.getByText('Preview inputs passed local validation.').waitFor();
  await button('Reset').click();
  assert.equal(await buildType.inputValue(), 'DEV');
  await page.reload();
  await page.getByText('Saved locally').waitFor();
  await button('Create job').click();
  assert.equal(await page.getByLabel('Create missing folders').isChecked(), false);
  const path = page.getByLabel(/Job path/);
  assert.equal(await path.inputValue(), 'test-v1');
  await button('Preview build form').click();
  await dialog.getByText('Pipeline job preview').waitFor();
  await button('Back to job').click();
  await button('Freestyle').click();
  await button('Preview build form').click();
  await dialog.getByText('Freestyle job preview').waitFor();
  await button('Back to job').click();
  assert.equal(await path.inputValue(), 'test-v1');
  for (const [input, name] of [
    ['test-v1', 'test-v1'],
    ['', 'test-v1'],
    ['other/', 'test-v1'],
    ['build', 'build'],
    ['team', 'team'],
  ]) {
    await path.fill(input);
    await button('Browse folders').click();
    await button('team').waitFor();
    assert.equal(await button('org').count(), 0);
    await button('team').click();
    await button('Use folder').click();
    assert.equal(await path.inputValue(), 'team/' + name);
    assert.equal(await button('Review job').isEnabled(), true);
  }
  await button('Review job').click();
  await button('Create disabled job').waitFor();
  await button('Preview build form').click();
  await dialog.getByRole('heading', { name: 'team/team', exact: true }).waitFor();
  await button('Back to job').click();
  assert.equal(await button('Create disabled job').isEnabled(), true);
  assert.deepEqual(errors, []);
  console.log('Inspector, preview and folder checks passed');
} finally {
  await browser.close();
}
