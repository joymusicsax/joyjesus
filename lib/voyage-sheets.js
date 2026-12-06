const oauth = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/spreadsheets';
const utf8 = new TextEncoder();

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function accessToken(credentials) {
  const account = JSON.parse(credentials);
  const issued = Math.floor(Date.now() / 1000);
  const encode = value => base64url(utf8.encode(JSON.stringify(value)));
  const claim = encode({ alg: 'RS256', typ: 'JWT' }) + '.' +
    encode({ iss: account.client_email, scope, aud: oauth, iat: issued, exp: issued + 300 });
  const pem = account.private_key.replace(/-----[^-]+-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, utf8.encode(claim)));
  const response = await fetch(oauth, { method: 'POST', body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: claim + '.' + base64url(signature),
  }) });
  if (!response.ok) throw new Error('Google OAuth ' + response.status);
  return (await response.json()).access_token;
}

export async function mirrorPost(env, post) {
  const token = await accessToken(env.VOYAGE_SHEETS_SERVICE_ACCOUNT);
  const range = encodeURIComponent("'公開動態'!A:F");
  const response = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(env.VOYAGE_SHEETS_ID) +
    '/values/' + range + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: [[post.id, new Date(post.timestamp).toISOString(), post.kind, post.author, post.boat, post.body]] }),
  });
  if (!response.ok) throw new Error('Google Sheets ' + response.status);
}

export async function updateMirroredPost(env, post, removed) {
  const token = await accessToken(env.VOYAGE_SHEETS_SERVICE_ACCOUNT);
  const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(env.VOYAGE_SHEETS_ID) + '/values/';
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const response = await fetch(base + encodeURIComponent("'公開動態'!A:A"), { headers });
  if (!response.ok) throw new Error('Google Sheets ' + response.status);
  const { values = [] } = await response.json();
  await Promise.all(values.flatMap(([value], index) => {
    if (value !== post.id) return [];
    const row = index + 1;
    const range = encodeURIComponent(removed ? "'公開動態'!A" + row + ':F' + row : "'公開動態'!F" + row);
    return [fetch(base + range + (removed ? ':clear' : '?valueInputOption=RAW'), {
      method: removed ? 'POST' : 'PUT', headers,
      body: JSON.stringify(removed ? {} : { values: [[post.body]] }),
    }).then(result => {
      if (!result.ok) throw new Error('Google Sheets ' + result.status);
    })];
  }));
}
