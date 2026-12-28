// Tests the /stream token and origin check offline: tokens are signed with a local key whose
// public JWKS is preloaded into the verifier, so no call goes to Cognito.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { WebSocketServer, WebSocket } from 'ws';
import {
  WS_PROTOCOL,
  createVerifier,
  createUpgradeAuthenticator,
  attachAuthenticatedUpgrade,
  handleProtocols,
  loadAuthConfig,
} from './auth.mjs';

const REGION = 'us-east-1';
const POOL_ID = 'us-east-1_TestPool1';
const OTHER_POOL_ID = 'us-east-1_OtherPool';
const CLIENT_ID = 'testclientid123';
const ORIGIN = 'https://d111111abcdef8.cloudfront.net';
const KID = 'test-key-1';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: otherPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }] };

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

function makeToken({ pool = POOL_ID, clientId = CLIENT_ID, tokenUse = 'access', expIn = 3600, key = privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const payload = b64url({
    sub: 'user-1',
    iss: `https://cognito-idp.${REGION}.amazonaws.com/${pool}`,
    client_id: clientId,
    token_use: tokenUse,
    scope: 'aws.cognito.signin.user.admin',
    iat: now - 60,
    exp: now + expIn,
  });
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), key).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

let server;
let port;
let connections = 0;

before(async () => {
  const verifier = createVerifier({ userPoolId: POOL_ID, clientId: CLIENT_ID });
  verifier.cacheJwks(jwks);
  const wss = new WebSocketServer({ noServer: true, handleProtocols });
  // Stands in for server.mjs's handler, which starts HealthScribe and later writes to S3.
  wss.on('connection', (ws) => {
    connections += 1;
    ws.send('connected');
  });
  server = http.createServer((req, res) => res.end('OK'));
  attachAuthenticatedUpgrade(server, wss, createUpgradeAuthenticator({ verifier, allowedOrigins: [ORIGIN] }));
  server.listen(0);
  await once(server, 'listening');
  port = server.address().port;
});

after(() => server.close());

// Resolves to { opened, status, protocol } for one connection attempt.
function connect({ protocols = [], origin = ORIGIN, path = '/stream' } = {}) {
  return new Promise((resolve) => {
    const options = origin ? { origin } : {};
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocols, options);
    ws.on('unexpected-response', (req, res) => {
      resolve({ opened: false, status: res.statusCode });
      req.destroy();
    });
    ws.on('message', () => {
      resolve({ opened: true, protocol: ws.protocol });
      ws.close();
    });
    ws.on('error', () => resolve({ opened: false, status: 'error' }));
  });
}

async function expectRejected(attempt, status) {
  const before = connections;
  const result = await attempt;
  assert.equal(result.opened, false);
  assert.equal(result.status, status);
  assert.equal(connections, before, 'connection handler must not run');
}

test('no token is rejected with 401', () => expectRejected(connect(), 401));

test('subprotocol without a token is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL] }), 401));

test('garbage token is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, 'not.a.jwt'] }), 401));

test('expired token is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken({ expIn: -60 })] }), 401));

test('token from another user pool is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken({ pool: OTHER_POOL_ID })] }), 401));

test('token from another pool signed with another key is rejected with 401', () =>
  expectRejected(
    connect({ protocols: [WS_PROTOCOL, makeToken({ pool: OTHER_POOL_ID, key: otherPrivateKey })] }),
    401
  ));

test('token signed with the wrong key is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken({ key: otherPrivateKey })] }), 401));

test('token for another app client is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken({ clientId: 'someotherclient' })] }), 401));

test('ID token instead of access token is rejected with 401', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken({ tokenUse: 'id' })] }), 401));

test('valid token from the wrong origin is rejected with 403', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken()], origin: 'https://evil.example.com' }), 403));

test('valid token with no Origin header is rejected with 403', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken()], origin: null }), 403));

test('other paths are rejected with 404', () =>
  expectRejected(connect({ protocols: [WS_PROTOCOL, makeToken()], path: '/other' }), 404));

test('valid token from the allowed origin connects and gets the app subprotocol back', async () => {
  const before = connections;
  const result = await connect({ protocols: [WS_PROTOCOL, makeToken()] });
  assert.equal(result.opened, true);
  assert.equal(result.protocol, WS_PROTOCOL, 'server must echo the app subprotocol, not the token');
  assert.equal(connections, before + 1);
});

test('loadAuthConfig fails closed when settings are missing', () => {
  assert.throws(() => loadAuthConfig({}), /COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID, ALLOWED_ORIGINS/);
  assert.deepEqual(
    loadAuthConfig({ COGNITO_USER_POOL_ID: POOL_ID, COGNITO_CLIENT_ID: CLIENT_ID, ALLOWED_ORIGINS: `${ORIGIN}/, http://localhost:5173` }),
    { userPoolId: POOL_ID, clientId: CLIENT_ID, allowedOrigins: [ORIGIN, 'http://localhost:5173'] }
  );
});

// Starts the real server.mjs (no AWS call happens: every request here is rejected or is /health).
function startServer(env) {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('.', import.meta.url),
    env: { PATH: process.env.PATH, AWS_REGION: REGION, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  return { child, output: () => output };
}

test('server.mjs refuses to start without auth settings', async () => {
  const { child, output } = startServer({ PORT: '0' });
  const [code] = await once(child, 'exit');
  assert.notEqual(code, 0);
  assert.match(output(), /Missing required configuration/);
});

test('server.mjs: /health is open, /stream without a token is refused, CORS is limited', async () => {
  const testPort = 30000 + Math.floor(Math.random() * 20000);
  const { child, output } = startServer({
    PORT: String(testPort),
    COGNITO_USER_POOL_ID: POOL_ID,
    COGNITO_CLIENT_ID: CLIENT_ID,
    ALLOWED_ORIGINS: ORIGIN,
  });
  try {
    for (let i = 0; i < 50 && !output().includes('Server running'); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const health = await fetch(`http://127.0.0.1:${testPort}/health`, { headers: { Origin: 'https://evil.example.com' } });
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('access-control-allow-origin'), null);
    const allowed = await fetch(`http://127.0.0.1:${testPort}/health`, { headers: { Origin: ORIGIN } });
    assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN);

    const result = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${testPort}/stream`, [], { origin: ORIGIN });
      ws.on('unexpected-response', (req, res) => resolve(res.statusCode));
      ws.on('open', () => resolve('opened'));
      ws.on('error', () => resolve('error'));
    });
    assert.equal(result, 401);
    assert.doesNotMatch(output(), /New session created/);
  } finally {
    child.kill();
  }
});
