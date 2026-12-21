import { openStudio, studioCredentials } from './studio-auth.mjs';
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
  const compatibility = {
    server: 'Lab',
    url: 'https://example.org',
    available: true,
    checks: [],
    unknown: [],
    blocked: [],
  };
  const writes = [];
  await page.route('**/api/workspace', (r) =>
    r.fulfill({ json: { title: 'test-v1', parameters, groups: [] } }),
  );
  await page.route('**/api/profiles', (r) =>
    r.fulfill({
      json: [
        { id: 1, name: 'Lab', url: 'https://example.org', username: 'test' },
        { id: 2, name: 'Builds', url: 'https://builds.example.org', username: 'test' },
      ],
    }),
  );
  await page.route('**/api/jenkins/jobs?*', (r) =>
    r.fulfill({
      json: new URL(r.request().url()).searchParams.get('path')
        ? [{ name: 'release', path: 'team/release', folder: false, regularFolder: false }]
        : [
            { name: 'team', path: 'team', folder: true, regularFolder: true },
            { name: 'org', path: 'org', folder: true, regularFolder: false },
          ],
    }),
  );
  await page.route('**/api/jenkins/review', (r) => r.fulfill({ json: { warnings: [], compatibility } }));
  await page.route('**/api/jenkins/create', (r) => {
    writes.push({ action: 'create', body: r.request().postDataJSON() });
    return r.fulfill({ json: { url: 'https://example.org/job/team/job/team/' } });
  });
  await page.route('**/api/jenkins/import?*', (r) => {
    const query = new URL(r.request().url()).searchParams;
    assert.equal(query.get('path'), 'team/release');
    assert.equal(query.get('profile'), '2');
    return r.fulfill({
      json: { title: 'team/release', parameters: [param('ENV', 'String')], groups: [], warnings: [] },
    });
  });
  await page.route('**/api/jenkins/diff', (r) =>
    r.fulfill({
      json: {
        diff: '-<defaultValue/>\n+<defaultValue>production</defaultValue>',
        revision: 'reviewed-xml',
        warnings: [],
        compatibility,
      },
    }),
  );
  await page.route('**/api/jenkins/backups?*', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/jenkins/update', (r) => {
    writes.push({ action: 'update', body: r.request().postDataJSON() });
    return r.fulfill({ json: { backup: 7 } });
  });
  await openStudio(page, studioUrl);
  await page.getByText('Saved locally').waitFor();
  assert.equal(await page.getByLabel('Appearance').inputValue(), 'dark');
  assert.equal(await page.locator('.inline-settings').count(), 0);
  const buildTypeCard = page.locator('.field-card').filter({ hasText: 'BUILD_TYPE' }).first();
  await buildTypeCard.getByLabel('Default for BUILD_TYPE').selectOption('TAG');
  await button('Preview').click();
  assert.equal(await page.locator('dialog').getByLabel('BUILD_TYPE').inputValue(), 'TAG');
  await button('Close dialog').click();
  await buildTypeCard.getByLabel('Default for BUILD_TYPE').selectOption('DEV');
  await buildTypeCard.locator('.card-select').click();
  assert.equal(
    await buildTypeCard.locator('.inline-settings').getByLabel('Parameter name').inputValue(),
    'BUILD_TYPE',
  );
  await buildTypeCard.locator('.card-select').click();
  assert.equal(await page.locator('.inline-settings').count(), 0);
  await button('Dependencies').click();
  assert.ok((await page.locator('.dependency-list .edge').count()) > 0);
  await button('Edit form').click();
  await page.locator('.parameter-type-picker > summary').click();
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
  await button('Close dialog').click();
  await button('Add from text').click();
  await dialog.getByLabel(/Describe a parameter/).fill('תיצור פרמטר של גיט בשם RELEASE_TAG עם תגים');
  await button('Read instruction').click();
  assert.equal(await dialog.getByLabel('Parameter type').inputValue(), 'Git Parameter');
  assert.equal(await dialog.getByLabel('Parameter name', { exact: true }).inputValue(), 'RELEASE_TAG');
  assert.equal(await dialog.getByLabel('Git selector').inputValue(), 'PT_TAG');
  assert.equal(await button('Add parameter').isDisabled(), true);
  await dialog
    .getByLabel(/Describe a parameter/)
    .fill('תיצור פרמטר של גיט בשם RELEASE_TAG עם תגים https://git.example.org/demo.git');
  await button('Read instruction').click();
  assert.equal(
    await dialog.getByLabel('Git repository URL').inputValue(),
    'https://git.example.org/demo.git',
  );
  await dialog.getByLabel(/Jenkins credential ID/).fill('demo-credential');
  await button('Add parameter').click();
  assert.equal(await page.getByLabel(/Git checkout URL/).inputValue(), 'https://git.example.org/demo.git');
  await button('Add from text').click();
  await dialog
    .getByLabel(/Describe a parameter/)
    .fill('Create a choice parameter name: DEPLOYMENT options: DEV, QA');
  await button('Read instruction').click();
  assert.equal(await dialog.getByLabel('Parameter type').inputValue(), 'Choice');
  assert.equal(await dialog.getByLabel('Parameter name', { exact: true }).inputValue(), 'DEPLOYMENT');
  await button('Add parameter').click();
  await page.locator('.field-card .card-select').getByText('DEPLOYMENT', { exact: true }).waitFor();
  await page.reload();
  await page.getByText('Saved locally').waitFor();
  await page.locator('.parameter-type-picker > summary').click();
  const library = page.locator('.parameter-type-picker .library');
  await library.getByRole('button', { name: 'String', exact: true }).dragTo(page.locator('.dropzone'));
  const added = page
    .locator('.field-card')
    .filter({ has: page.locator('.card-label strong').getByText('STRING', { exact: true }) });
  await added.locator('.inline-settings').getByLabel('Parameter name').fill('RELEASE_NOTE');
  await button('Connect BUILD_TYPE').click();
  await page.getByRole('button', { name: 'RELEASE_NOTE String', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Condition builder' }).waitFor();
  await button('Apply conditions').click();
  await dialog.waitFor({ state: 'hidden' });
  await button('Dependencies').click();
  await page.locator('.edge').getByText('RELEASE_NOTE', { exact: true }).waitFor();
  await button('Edit form').click();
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
  assert.equal(writes.length, 0);
  await button('Create disabled job').click();
  await page.getByText('Created disabled job').waitFor();
  assert.deepEqual(
    writes.map(({ action, body }) => [action, body.path, body.profile]),
    [['create', 'team/team', 1]],
  );

  await button('Edit existing job').click();
  await dialog.getByLabel('Connection profile').selectOption('2');
  await button('team').click();
  await button('release').click();
  assert.equal(await dialog.getByLabel(/Job path/).inputValue(), 'team/release');
  await button('Load job to edit').click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByLabel('Default for ENV').fill('production');
  await button('Save to Jenkins').click();
  assert.equal(await dialog.getByLabel('Connection').inputValue(), '2');
  assert.ok(await dialog.getByLabel('Connection').isDisabled());
  assert.equal(await dialog.getByLabel(/Job path/).inputValue(), 'team/release');
  assert.ok((await dialog.getByLabel(/Job path/).getAttribute('readonly')) !== null);
  await button('Review changes').click();
  await button('Save changes').waitFor();
  assert.equal(writes.length, 1);
  assert.ok(await button('Save changes').isDisabled());
  await dialog.getByLabel('Apply this XML change to Jenkins').check();
  await button('Save changes').click();
  await dialog.getByText('Updated parameters.', { exact: false }).waitFor();
  const saved = writes[1];
  assert.equal(saved.action, 'update');
  assert.equal(saved.body.path, 'team/release');
  assert.equal(saved.body.profile, 2);
  assert.equal(saved.body.revision, 'reviewed-xml');
  assert.equal(saved.body.confirmed, true);
  assert.equal(saved.body.parameters[0].default, 'production');
  assert.deepEqual(errors, []);
  console.log('Inspector, preview, folder, create and existing-job save checks passed');
} finally {
  await browser.close();
}
