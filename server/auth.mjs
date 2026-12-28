import http from 'http';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

// Subprotocol the browser offers next to its access token. The server echoes this value back,
// never the token, so the token is not reflected in the handshake response.
export const WS_PROTOCOL = 'asclepius.v1';

export function parseAllowedOrigins(value) {
  return (value || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

// Reads the auth settings from the environment. Missing settings stop the server (fail closed)
// instead of letting it accept unauthenticated streams.
export function loadAuthConfig(env = process.env) {
  const userPoolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const missing = [
    !userPoolId && 'COGNITO_USER_POOL_ID',
    !clientId && 'COGNITO_CLIENT_ID',
    allowedOrigins.length === 0 && 'ALLOWED_ORIGINS',
  ].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(`Missing required configuration: ${missing.join(', ')}`);
  }
  return { userPoolId, clientId, allowedOrigins };
}

// Verifies Cognito access tokens issued by this deployment's user pool to this app client.
export function createVerifier({ userPoolId, clientId }) {
  return CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: 'access' });
}

// Picks the access token out of the Sec-WebSocket-Protocol header: "asclepius.v1, <token>".
export function tokenFromProtocols(header) {
  const protocols = (header || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!protocols.includes(WS_PROTOCOL)) return null;
  return protocols.find((p) => p !== WS_PROTOCOL) || null;
}

export function createUpgradeAuthenticator({ verifier, allowedOrigins }) {
  const origins = new Set(allowedOrigins);
  return async (req) => {
    const origin = req.headers.origin;
    if (!origin || !origins.has(origin)) {
      return { ok: false, status: 403, reason: 'origin not allowed' };
    }
    const token = tokenFromProtocols(req.headers['sec-websocket-protocol']);
    if (!token) {
      return { ok: false, status: 401, reason: 'missing token' };
    }
    try {
      const claims = await verifier.verify(token);
      return { ok: true, claims };
    } catch {
      return { ok: false, status: 401, reason: 'invalid token' };
    }
  };
}

// ws calls this to choose the subprotocol it answers with.
export function handleProtocols(protocols) {
  return protocols.has(WS_PROTOCOL) ? WS_PROTOCOL : false;
}

function rejectUpgrade(socket, status) {
  socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

// Runs the auth check on every WebSocket upgrade before the 'connection' handler (which starts the
// HealthScribe stream and later writes audio to S3) can run. `wss` must be created with noServer: true.
export function attachAuthenticatedUpgrade(server, wss, authenticate, path = '/stream') {
  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    let pathname = null;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      // fall through to 404
    }
    if (pathname !== path) {
      rejectUpgrade(socket, 404);
      return;
    }
    const result = await authenticate(req);
    if (!result.ok) {
      console.warn(`Rejected WebSocket upgrade: ${result.reason}`);
      rejectUpgrade(socket, result.status);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, result.claims);
    });
  });
}
