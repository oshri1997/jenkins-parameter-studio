export function studioCredentials(url, password = process.env.STUDIO_PASSWORD) {
  return password ? { origin: new URL(url).origin, username: 'studio', password } : undefined;
}

export function studioAuthHeader(password = process.env.STUDIO_PASSWORD) {
  return password ? { authorization: `Basic ${Buffer.from('studio:' + password).toString('base64')}` } : {};
}
