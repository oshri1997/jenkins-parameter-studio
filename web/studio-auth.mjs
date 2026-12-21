export function studioCredentials(
  url,
  password = process.env.STUDIO_PASSWORD,
  username = process.env.STUDIO_USERNAME || 'studio',
) {
  return password ? { origin: new URL(url).origin, username, password } : undefined;
}

export function studioAuthHeader(
  password = process.env.STUDIO_PASSWORD,
  username = process.env.STUDIO_USERNAME || 'studio',
) {
  return password
    ? { authorization: `Basic ${Buffer.from(username + ':' + password).toString('base64')}` }
    : {};
}

export async function openStudio(
  page,
  url,
  password = process.env.STUDIO_PASSWORD,
  username = process.env.STUDIO_USERNAME || 'studio',
) {
  await page.goto(url);
  if (new URL(page.url()).pathname !== '/login') return;
  if (!password) throw new Error('Set STUDIO_PASSWORD to test a Studio instance that requires login');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(new URL('/', url).href);
}
