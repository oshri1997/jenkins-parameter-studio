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
const job = base + '/job/studio-lab/job/releases/job/searchable-refs/';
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
  assert.equal(await page.getByLabel('Appearance').inputValue(),'dark');
  await btn('New design').click();
  await btn('Start empty').click();
  await page.locator('.parameter-type-picker > summary').click();
  await btn('Git Parameter').click();
  await page.getByPlaceholder('https://git.example.com/team/repo.git').fill('git://127.0.0.1/demo.git');
  await page.getByLabel('Git selector').selectOption('PT_BRANCH_TAG');
  await page.getByLabel('Parameter name').fill('GIT_REF');
  await btn('String').click();
  await page.getByLabel('Parameter name').fill('BRANCH_NOTE');
  await drag(0,1);
  await btn('Apply conditions').click();
  await btn('Choice').click();
  await page.getByLabel('Parameter name').fill('TARGET');
  await page.getByLabel('Options').fill('Alpha\nBeta\nGamma');
  await page.getByLabel('Enable search in Jenkins').check();
  await btn('Delete TARGET from canvas').click();
  assert.equal(await page.locator('.field-card').count(),2);
  await btn('Undo deletion').click();
  assert.equal(await page.locator('.field-card').count(),3);
  await page.getByLabel('Find fields').fill('TARGET');
  assert.equal(await page.locator('.field-card').count(),1);
  await page.getByLabel('Find fields').clear();
  await page.screenshot({path:'../screenshots/10-dark-editor.png'});
  await btn('Preview').click();
  const d=page.locator('dialog');
  await d.getByLabel('Search GIT_REF').fill('feature');
  await d.locator('select').first().selectOption('feature/demo');
  await d.getByLabel('BRANCH_NOTE').fill('test');
  await d.getByLabel('Search GIT_REF').clear();
  await d.locator('select').first().selectOption('v1.2');
  assert.equal(await d.getByLabel('BRANCH_NOTE').count(),0);
  await btn('Close dialog').click();
  console.log('Dark mode, delete/undo, search and preview passed');
  if ((await call('config.xml')).status === 404) {
    await btn('Create job').click();
    await page.getByPlaceholder('team/releases/build').fill('studio-lab/releases/searchable-refs');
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

  const refs=page.locator('#gitParameterSelect');
  await refs.selectOption('feature/demo');
  const note=param('BRANCH_NOTE').locator('input[name=value]:not([type=hidden])');
  await note.fill('test');
  await refs.selectOption('v1.2');
  await note.waitFor({state:'detached'});

  await param('GIT_REF').locator('input[name=quickFilter]').pressSequentially('feature');
  await param('TARGET').locator('.uno_choice_filter').pressSequentially('Beta');
  await page.waitForFunction(()=>['GIT_REF','TARGET'].every(name=>document.querySelector('input[name=name][value='+name+']').closest('div[name=parameter]').querySelectorAll('select option').length===1));
  assert.deepEqual(await refs.locator('option').allTextContents(),['feature/demo']);
  assert.deepEqual(await param('TARGET').locator('option').allTextContents(),['Beta']);
  await page.screenshot({path:'../screenshots/11-jenkins-filters.png',fullPage:true});
  console.log('Jenkins branch/tag visibility and both search filters passed');
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-700));
  throw e;
} finally {
  if (enabled) await call('disable', 'POST');
  await browser.close();
}
