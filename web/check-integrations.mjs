import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.route('**/api/workspace', (r) =>
    r.fulfill({ json: { title: 'test-v1', parameters: [], groups: [] } }),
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
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8085');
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
  await page.reload();
  await page.getByText('Saved locally').waitFor();
  await button('Create job').click();
  assert.equal(await page.getByLabel('Create missing folders').isChecked(), false);
  const path = page.getByLabel(/Job path/);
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
  assert.deepEqual(errors, []);
  console.log('Inspector, preview and folder checks passed');
} finally {
  await browser.close();
}
