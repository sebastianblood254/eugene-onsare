const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const WebSocket = require('ws');

function loadEnvironmentFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;

  const contents = fs.readFileSync(envPath, 'utf8');
  contents.split(/\r?\n/).forEach((line) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.prototype.hasOwnProperty.call(process.env, match[1])) return;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    process.env[match[1]] = value;
  });
}

loadEnvironmentFile();

const app = express();
const port = Number(process.env.PORT || 3005);
const clientId = (process.env.DERIV_CLIENT_ID || '').trim();
const placeholderClientId = /^(?:replace|your|example|insert)(?:[_\s-]|$)/i.test(clientId);
const sessionSecret = process.env.SESSION_SECRET || '';
const redirectUri = process.env.DERIV_REDIRECT_URI || `http://localhost:${port}/api/deriv/oauth/callback`;
const frontendUrl = (process.env.FRONTEND_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const sessionCookieName = 'vision_deriv_sid';
const stateCookieName = 'vision_deriv_oauth_state';
const secureCookies = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true';
const pendingOAuth = new Map();
const sessions = new Map();
const rateLimits = new Map();
const pendingProposals = new Map();
const derivAppId = process.env.DERIV_APP_ID || '1089';
const derivApiBaseUrl = 'https://api.derivws.com';
const maxSessionCount = 500;
const personalTokenSessionLifetime = 8 * 60 * 60 * 1000;
const tradeSymbols = new Set(['R_10', 'R_25', 'R_50', 'R_75', 'R_100', '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V']);
const digitContractTypes = new Set(['DIGITOVER', 'DIGITUNDER']);
const tradeQuoteLifetime = 30_000;
const botTradeSymbol = 'stpRNG4';
const botTradeSymbols = new Set([...tradeSymbols, botTradeSymbol]);
const botContractTypes = new Set(['CALL', 'PUT']);
const botStakeLimit = 50;
const botOrderLastAt = new Map();

if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(compression({
  filter(req, res) {
    return !req.path.startsWith('/api/') && compression.filter(req, res);
  }
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, _res, next) => {
  req.cookies = (req.headers.cookie || '').split(';').reduce((cookies, part) => {
    const separator = part.indexOf('=');
    if (separator > 0) cookies[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
    return cookies;
  }, {});
  next();
});

function randomString(bytes = 48) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('base64url');
}

function safeEqual(first, second) {
  const left = Buffer.from(String(first || ''));
  const right = Buffer.from(String(second || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function setCookieOptions(pathname, maxAge) {
  return {
    httpOnly: true,
    secure: secureCookies,
    sameSite: 'lax',
    path: pathname,
    maxAge
  };
}

function clearStateCookie(res) {
  res.clearCookie(stateCookieName, setCookieOptions('/api/deriv/oauth', 0));
}

function requireOAuthConfig(res) {
  if (!clientId || placeholderClientId || sessionSecret.length < 48) {
    res.status(503).json({
      error: 'Deriv OAuth is not configured. Set DERIV_CLIENT_ID to a registered OAuth client ID (not the example placeholder) and SESSION_SECRET to at least 48 characters in .env.'
    });
    return false;
  }
  return true;
}

function isOAuthConfigured() {
  return Boolean(clientId && !placeholderClientId && sessionSecret.length >= 48);
}

function getSession(req) {
  const sid = req.cookies[sessionCookieName];
  if (!sid) return null;
  const session = sessions.get(sid);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(sid);
    return null;
  }
  return session;
}

function clearDerivSession(req, res) {
  const sid = req.cookies[sessionCookieName];
  if (sid) {
    sessions.delete(sid);
    pendingProposals.forEach((quote, quoteId) => {
      if (quote.sessionId === sid) pendingProposals.delete(quoteId);
    });
  }
  res.clearCookie(sessionCookieName, setCookieOptions('/', 0));
}

function saveSession(res, accessToken, authType, lifetimeMs) {
  const now = Date.now();
  sessions.forEach((session, sid) => {
    if (session.expiresAt <= now) sessions.delete(sid);
  });
  if (sessions.size >= maxSessionCount) return false;
  const sid = crypto.createHmac('sha256', sessionSecret).update(randomString(32)).digest('hex');
  sessions.set(sid, {
    accessToken,
    authType,
    expiresAt: now + lifetimeMs
  });
  res.cookie(sessionCookieName, sid, setCookieOptions('/', lifetimeMs));
  return true;
}

function limitOAuthRequests(req, res, next) {
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  if (rateLimits.size > 1000) {
    rateLimits.forEach((value, address) => {
      if (value.resetAt <= now) rateLimits.delete(address);
    });
  }
  const record = rateLimits.get(key);
  if (!record || record.resetAt <= now) {
    rateLimits.set(key, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (record.count >= 20) {
    return res.status(429).json({ error: 'Too many Deriv connection requests. Try again shortly.' });
  }
  record.count += 1;
  return next();
}

app.get('/api/config.js', (_req, res) => {
  res.type('application/javascript').send(`window.DERIV_APP_ID = ${JSON.stringify(derivAppId)};`);
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'healthy', uptime: process.uptime(), timestamp: new Date().toISOString() });
});

app.get('/api/deriv/status', (req, res) => {
  const now = Date.now();
  sessions.forEach((session, sid) => {
    if (session.expiresAt <= now) sessions.delete(sid);
  });
  const session = getSession(req);
  if (!session && req.cookies[sessionCookieName]) {
    res.clearCookie(sessionCookieName, setCookieOptions('/', 0));
  }
  res.json({
    configured: isOAuthConfigured(),
    connected: Boolean(session),
    tradingEnabled: Boolean(session),
    expiresAt: session ? session.expiresAt : null
  });
});

function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  const host = req.get('host');
  if (!origin || !host) {
    return res.status(403).json({ error: 'A same-origin browser request is required.' });
  }
  try {
    if (new URL(origin).origin !== `${req.protocol}://${host}`) {
      return res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
    }
  } catch (_error) {
    return res.status(403).json({ error: 'The request origin is invalid.' });
  }
  return next();
}

async function derivRestRequest(session, pathname, method = 'GET') {
  const headers = { Authorization: `Bearer ${session.accessToken}` };
  if (session.authType === 'personal-access-token') headers['Deriv-App-ID'] = derivAppId;
  const response = await fetch(`${derivApiBaseUrl}${pathname}`, {
    method,
    headers,
    signal: AbortSignal.timeout(15_000)
  });
  const responseText = await response.text();
  let payload;
  try {
    payload = responseText ? JSON.parse(responseText) : null;
  } catch (_error) {
    const error = new Error('Deriv returned an unreadable API response.');
    error.status = response.status;
    throw error;
  }
  if (!response.ok) {
    const apiError = payload && Array.isArray(payload.errors) ? payload.errors[0] : null;
    const error = new Error(apiError && typeof apiError.message === 'string'
      ? apiError.message
      : `Deriv rejected the API request (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload && payload.data;
}

app.post('/api/deriv/token/login', requireSameOrigin, limitOAuthRequests, async (req, res) => {
  if (sessionSecret.length < 48) {
    return res.status(503).json({ error: 'Secure server-side sessions are not configured. Set SESSION_SECRET to at least 48 characters in .env.' });
  }
  const token = req.body && typeof req.body.token === 'string' ? req.body.token.trim() : '';
  if (token.length < 20 || token.length > 8192 || /[\u0000-\u001f\u007f]/.test(token)) {
    return res.status(400).json({ error: 'Enter a valid Deriv Personal Access Token.' });
  }

  const session = { accessToken: token, authType: 'personal-access-token' };
  try {
    await getDemoOptionsAccount(session);
    if (!saveSession(res, token, 'personal-access-token', personalTokenSessionLifetime)) {
      return res.status(503).json({ error: 'The server has reached its active session limit. Try again later.' });
    }
    return res.json({ ok: true, expiresIn: personalTokenSessionLifetime / 1000 });
  } catch (error) {
    const upstreamStatus = Number.isInteger(error.status) ? error.status : null;
    const tokenRejected = [400, 401, 403].includes(upstreamStatus);
    const noDemoAccount = error.code === 'NO_DEMO_OPTIONS_ACCOUNT';
    let status = 502;
    let message = 'Deriv could not verify the token right now. Check the server connection and try again.';
    if (noDemoAccount) {
      status = 403;
      message = 'The token is valid, but no demo Options account is available. Create or select a demo Options account; real-money accounts are not used.';
    } else if (tokenRejected) {
      status = upstreamStatus === 400 ? 400 : 401;
      message = 'Deriv rejected the token request. Confirm the token is active, has Read and Trade access, and was issued for the Deriv app configured on this server.';
    } else if (upstreamStatus === 429) {
      status = 429;
      message = 'Deriv is temporarily rate-limiting token checks. Wait a moment and try again.';
    } else if (upstreamStatus && upstreamStatus < 500) {
      message = `Deriv returned an unexpected HTTP ${upstreamStatus} response. Check the server's Deriv API configuration.`;
    }
    const failureCategory = noDemoAccount ? 'no demo account'
      : upstreamStatus ? `HTTP ${upstreamStatus}` : error.name || 'unknown error';
    console.warn(`[Deriv PAT login] Verification failed (${failureCategory}).`);
    return res.status(status).json({ error: message });
  }
});

async function getDemoOptionsAccount(session) {
  const accounts = await derivRestRequest(session, '/trading/v1/options/accounts');
  if (!Array.isArray(accounts)) {
    throw new Error('Deriv did not return a usable account list. Reconnect your account and try again.');
  }
  const demo = accounts.find((account) => account && account.account_type === 'demo');
  if (!demo) {
    const error = new Error('No demo Options account is available. Real-money trading is disabled.');
    error.code = 'NO_DEMO_OPTIONS_ACCOUNT';
    throw error;
  }
  if (typeof demo.account_id !== 'string' || typeof demo.currency !== 'string' || !demo.currency) {
    throw new Error('Deriv did not return a usable demo account and currency.');
  }
  return { accountId: demo.account_id, currency: demo.currency };
}

async function getBotBuilderAccounts(session) {
  const accounts = await derivRestRequest(session, '/trading/v1/options/accounts');
  if (!Array.isArray(accounts)) {
    throw new Error('Deriv did not return a usable account list.');
  }
  return accounts.filter((account) =>
    account &&
    typeof account.account_id === 'string' &&
    (!account.status || account.status === 'active') &&
    (session.authType !== 'personal-access-token' || account.account_type === 'demo')
  );
}

app.get('/api/deriv/bot-builder/accounts', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Log in with VISION to connect the Bot Builder.' });
  }

  try {
    return res.json({ data: await getBotBuilderAccounts(session) });
  } catch (error) {
    console.warn('[Bot Builder bridge] Account lookup failed:', error.status || error.name || 'unknown error');
    if (error.status === 401) {
      clearDerivSession(req, res);
      return res.status(401).json({ error: 'Your Deriv session has expired. Sign in again to use the Bot Builder.' });
    }
    return res.status(502).json({ error: 'Unable to load Deriv accounts for the Bot Builder.' });
  }
});

app.post('/api/deriv/bot-builder/otp', requireSameOrigin, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Log in with VISION to connect the Bot Builder.' });
  }

  const accountId = req.body && req.body.account_id;
  if (typeof accountId !== 'string' || !/^[A-Z0-9]{2,32}$/.test(accountId)) {
    return res.status(400).json({ error: 'A valid Deriv account ID is required.' });
  }

  try {
    const accounts = await getBotBuilderAccounts(session);
    const account = accounts.find((item) => item.account_id === accountId && (!item.status || item.status === 'active'));
    if (!account) {
      return res.status(404).json({ error: 'That account is not available in the current VISION session.' });
    }

    const otp = await derivRestRequest(
      session,
      `/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`,
      'POST'
    );
    if (!otp || typeof otp.url !== 'string') {
      throw new Error('Deriv did not return a WebSocket connection URL.');
    }
    return res.json({ url: otp.url });
  } catch (error) {
    console.warn('[Bot Builder bridge] WebSocket authorization failed:', error.status || error.name || 'unknown error');
    if (error.status === 401) {
      clearDerivSession(req, res);
      return res.status(401).json({ error: 'Your Deriv session has expired. Sign in again to use the Bot Builder.' });
    }
    return res.status(502).json({ error: 'Unable to authorize the selected Deriv account.' });
  }
});

async function derivWebSocketRequest(session, expectedAccountId, request) {
  const account = await getDemoOptionsAccount(session);
  if (expectedAccountId && account.accountId !== expectedAccountId) {
    throw new Error('The active demo account changed. Request a new quote.');
  }
  const otp = await derivRestRequest(
    session,
    `/trading/v1/options/accounts/${encodeURIComponent(account.accountId)}/otp`,
    'POST'
  );
  if (!otp || typeof otp.url !== 'string') {
    throw new Error('Deriv did not return a WebSocket connection URL.');
  }
  let websocketUrl;
  try {
    websocketUrl = new URL(otp.url);
  } catch (_error) {
    throw new Error('Deriv returned an invalid WebSocket connection URL.');
  }
  if (websocketUrl.protocol !== 'wss:' || websocketUrl.hostname !== 'api.derivws.com'
      || websocketUrl.pathname !== '/trading/v1/options/ws/demo' || !websocketUrl.searchParams.has('otp')) {
    throw new Error('Deriv returned an unexpected WebSocket connection URL.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const socket = new WebSocket(websocketUrl.toString(), {
      handshakeTimeout: 10_000
    });
    const timeout = setTimeout(() => {
      finish(new Error('Deriv WebSocket request timed out.'));
    }, 15_000);

    function finish(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (socket.readyState < WebSocket.CLOSING) socket.close();
      if (error) reject(error);
      else resolve(result);
    }

    socket.on('open', () => {
      socket.send(JSON.stringify({ ...request, req_id: 1 }));
    });
    socket.on('message', (data) => {
      let response;
      try {
        response = JSON.parse(data.toString());
      } catch (_error) {
        finish(new Error('Deriv returned an unreadable API response.'));
        return;
      }

      if (response.error) {
        finish(new Error(response.error.message || 'Deriv rejected the API request.'));
        return;
      }
      if (response.req_id === 1) {
        finish(null, { account, response });
      }
    });
    socket.on('error', () => finish(new Error('Could not connect to Deriv. Check the connection and try again.')));
    socket.on('close', () => {
      if (!settled) finish(new Error('Deriv closed the API connection before responding.'));
    });
  });
}

function getDerivSession(req, res) {
  const sessionId = req.cookies[sessionCookieName];
  const session = getSession(req);
  if (!session) {
    res.status(401).json({ error: 'Log in with Deriv or use an API token before using this tool.' });
    return null;
  }
  return { sessionId, session };
}

app.get('/api/deriv/trade/account', async (req, res) => {
  const authenticated = getDerivSession(req, res);
  if (!authenticated) return;
  try {
    const account = await getDemoOptionsAccount(authenticated.session);
    return res.json({
      currency: account.currency,
      accountType: 'demo',
      isVirtual: true
    });
  } catch (error) {
    return res.status(502).json({ error: error.message });
  }
});

app.post('/api/deriv/trade/proposal', requireSameOrigin, async (req, res) => {
  const authenticated = getDerivSession(req, res);
  if (!authenticated) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const amount = Number(body.amount);
  const duration = Number(body.duration);
  const prediction = Number(body.prediction);
  const hasPrediction = typeof body.prediction === 'number'
    ? Number.isInteger(body.prediction)
    : typeof body.prediction === 'string' && /^[0-9]$/.test(body.prediction);
  const validPrediction = hasPrediction && (body.contractType === 'DIGITOVER'
    ? prediction >= 0 && prediction <= 8
    : body.contractType === 'DIGITUNDER'
      ? prediction >= 1 && prediction <= 9
      : false);
  if (!tradeSymbols.has(body.symbol) || !digitContractTypes.has(body.contractType) || !validPrediction
      || !Number.isFinite(amount) || amount <= 0 || amount > 10_000
      || !Number.isInteger(duration) || duration < 1 || duration > 10) {
    return res.status(400).json({ error: 'Choose a supported market and digit direction, a valid prediction digit, a stake above 0 and no more than 10,000, and a duration from 1 to 10 ticks.' });
  }

  try {
    const account = await getDemoOptionsAccount(authenticated.session);
    const proposalResult = await derivWebSocketRequest(authenticated.session, account.accountId, {
      proposal: 1,
      amount,
      basis: 'stake',
      contract_type: body.contractType,
      barrier: String(prediction),
      currency: account.currency,
      duration,
      duration_unit: 't',
      underlying_symbol: body.symbol
    });
    const proposal = proposalResult.response.proposal;
    const askPrice = Number(proposal && proposal.ask_price);
    const payout = Number(proposal && proposal.payout);
    if (!proposal || typeof proposal.id !== 'string' || !Number.isFinite(askPrice) || !Number.isFinite(payout)) {
      return res.status(502).json({ error: 'Deriv did not return a complete price quote. No order was placed.' });
    }

    const now = Date.now();
    pendingProposals.forEach((item, id) => {
      if (item.expiresAt <= now) pendingProposals.delete(id);
    });
    const quoteId = crypto.randomBytes(24).toString('base64url');
    const expiresAt = now + tradeQuoteLifetime;
    pendingProposals.set(quoteId, {
      sessionId: authenticated.sessionId,
      accountId: account.accountId,
      proposalId: proposal.id,
      askPrice,
      expiresAt,
      accountType: 'demo'
    });
    setTimeout(() => pendingProposals.delete(quoteId), tradeQuoteLifetime).unref();
    return res.json({
      quoteId,
      symbol: body.symbol,
      contractType: body.contractType,
      amount,
      duration,
      durationUnit: 'ticks',
      prediction,
      currency: account.currency,
      accountType: 'demo',
      askPrice,
      payout,
      longcode: typeof proposal.longcode === 'string' ? proposal.longcode : '',
      expiresAt
    });
  } catch (error) {
    return res.status(502).json({ error: `${error.message} No order was placed.` });
  }
});

app.post('/api/deriv/trade/buy', requireSameOrigin, async (req, res) => {
  const authenticated = getDerivSession(req, res);
  if (!authenticated) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.quoteId !== 'string' || body.confirm !== true) {
    return res.status(400).json({ error: 'Review a current quote and confirm the order before submitting it.' });
  }
  const quote = pendingProposals.get(body.quoteId);
  if (!quote || quote.sessionId !== authenticated.sessionId) {
    return res.status(404).json({ error: 'This quote is unavailable. Request a new quote.' });
  }
  if (quote.expiresAt <= Date.now()) {
    pendingProposals.delete(body.quoteId);
    return res.status(410).json({ error: 'This quote expired. Request a new quote.' });
  }
  if (quote.accountType !== 'demo') {
    pendingProposals.delete(body.quoteId);
    return res.status(403).json({ error: 'Real-money trading is disabled. Request a demo-account quote.' });
  }

  pendingProposals.delete(body.quoteId);
  try {
    const result = await derivWebSocketRequest(authenticated.session, quote.accountId, {
      buy: quote.proposalId,
      price: quote.askPrice
    });
    const purchase = result.response.buy;
    if (!purchase || purchase.contract_id === undefined) {
      return res.status(502).json({ error: 'Deriv did not confirm the purchase. Check your Deriv account before retrying.' });
    }
    return res.json({
      contractId: purchase.contract_id,
      transactionId: purchase.transaction_id || null,
      buyPrice: Number(purchase.buy_price),
      longcode: typeof purchase.longcode === 'string' ? purchase.longcode : ''
    });
  } catch (error) {
    console.error('Deriv order submission was not confirmed:', error.message);
    return res.status(502).json({ error: 'Deriv did not confirm the order. Check your Deriv account before retrying.' });
  }
});

app.post('/api/deriv/bot/trade', requireSameOrigin, async (req, res) => {
  const authenticated = getDerivSession(req, res);
  if (!authenticated) return;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const amount = Number(body.amount);
  const duration = Number(body.duration);
  if (body.confirm !== true || !botTradeSymbols.has(body.symbol)
      || !botContractTypes.has(body.contractType)
      || !Number.isFinite(amount) || amount < 0.01 || amount > botStakeLimit
      || !Number.isInteger(duration) || duration < 1 || duration > 10) {
    return res.status(400).json({
      error: `Confirm a demo order for a supported synthetic market, choose Rise or Fall, set a stake from 0.01 to ${botStakeLimit}, and use a duration from 1 to 10 ticks.`
    });
  }

  const now = Date.now();
  const lastOrderAt = botOrderLastAt.get(authenticated.sessionId) || 0;
  if (now - lastOrderAt < 5_000) {
    return res.status(429).json({ error: 'Wait before submitting the next bot order.' });
  }
  botOrderLastAt.set(authenticated.sessionId, now);
  if (botOrderLastAt.size > maxSessionCount) {
    botOrderLastAt.forEach((_timestamp, sessionId) => {
      if (!sessions.has(sessionId)) botOrderLastAt.delete(sessionId);
    });
  }

  try {
    const account = await getDemoOptionsAccount(authenticated.session);
    const proposalResult = await derivWebSocketRequest(authenticated.session, account.accountId, {
      proposal: 1,
      amount,
      basis: 'stake',
      contract_type: body.contractType,
      currency: account.currency,
      duration,
      duration_unit: 't',
      underlying_symbol: body.symbol
    });
    const proposal = proposalResult.response.proposal;
    const askPrice = Number(proposal && proposal.ask_price);
    if (!proposal || typeof proposal.id !== 'string' || !Number.isFinite(askPrice)) {
      return res.status(502).json({ error: 'Deriv did not return a valid demo quote. No order was placed.' });
    }

    const buyResult = await derivWebSocketRequest(authenticated.session, account.accountId, {
      buy: proposal.id,
      price: askPrice
    });
    const purchase = buyResult.response.buy;
    if (!purchase || purchase.contract_id === undefined) {
      return res.status(502).json({ error: 'Deriv did not confirm the demo purchase. Check the demo account before retrying.' });
    }
    return res.json({
      contractId: String(purchase.contract_id),
      symbol: body.symbol,
      contractType: body.contractType,
      amount,
      duration,
      currency: account.currency,
      accountType: 'demo',
      buyPrice: Number(purchase.buy_price)
    });
  } catch (error) {
    console.error('Deriv demo bot order failed:', error.message);
    return res.status(502).json({ error: `${error.message} No live-money order can be placed by this bot.` });
  }
});

app.post('/api/deriv/bot/contract', requireSameOrigin, async (req, res) => {
  const authenticated = getDerivSession(req, res);
  if (!authenticated) return;
  const contractIdText = req.body && typeof req.body.contractId === 'string'
    ? req.body.contractId
    : '';
  const contractId = Number(contractIdText);
  if (!/^[1-9]\d{0,15}$/.test(contractIdText) || !Number.isSafeInteger(contractId)) {
    return res.status(400).json({ error: 'A valid demo contract ID is required.' });
  }

  try {
    const result = await derivWebSocketRequest(authenticated.session, null, {
      proposal_open_contract: 1,
      contract_id: contractId
    });
    const contract = result.response.proposal_open_contract;
    const profit = Number(contract && contract.profit);
    if (!contract || !Number.isFinite(profit)) {
      return res.status(502).json({ error: 'Deriv did not return the demo contract status.' });
    }
    return res.json({
      contractId: contractIdText,
      isSold: Boolean(contract.is_sold),
      status: typeof contract.status === 'string' ? contract.status : 'open',
      profit
    });
  } catch (error) {
    return res.status(502).json({ error: `${error.message} Check the demo contract in Deriv.` });
  }
});

app.get('/api/deriv/oauth/start', limitOAuthRequests, (req, res) => {
  const registration = req.query.prompt === 'registration';
  if (!isOAuthConfigured()) {
    return res.redirect(`${frontendUrl}/workspace?deriv=setup-required`);
  }

  const state = randomString(24);
  const verifier = randomString(48);
  pendingOAuth.set(state, { verifier, createdAt: Date.now() });
  res.cookie(stateCookieName, state, setCookieOptions('/api/deriv/oauth', 10 * 60 * 1000));
  setTimeout(() => pendingOAuth.delete(state), 10 * 60 * 1000).unref();

  const authorizationUrl = new URL('https://auth.deriv.com/oauth2/auth');
  authorizationUrl.searchParams.set('response_type', 'code');
  authorizationUrl.searchParams.set('client_id', clientId);
  authorizationUrl.searchParams.set('redirect_uri', redirectUri);
  authorizationUrl.searchParams.set('scope', 'trade');
  authorizationUrl.searchParams.set('state', state);
  authorizationUrl.searchParams.set('code_challenge', sha256(verifier));
  authorizationUrl.searchParams.set('code_challenge_method', 'S256');
  if (registration) authorizationUrl.searchParams.set('prompt', 'registration');
  res.redirect(authorizationUrl.toString());
});

app.get('/api/deriv/oauth/callback', limitOAuthRequests, async (req, res) => {
  const { code, state, error } = req.query;
  const pending = typeof state === 'string' ? pendingOAuth.get(state) : undefined;
  if (typeof state === 'string') pendingOAuth.delete(state);
  if (error) {
    clearStateCookie(res);
    return res.redirect(`${frontendUrl}/workspace?deriv=cancelled`);
  }
  if (typeof code !== 'string' || typeof state !== 'string') {
    clearStateCookie(res);
    return res.redirect(`${frontendUrl}/workspace?deriv=error`);
  }

  const browserState = req.cookies[stateCookieName];
  clearStateCookie(res);
  if (!pending || !browserState || !safeEqual(state, browserState) || Date.now() - pending.createdAt > 10 * 60 * 1000) {
    return res.redirect(`${frontendUrl}/workspace?deriv=error`);
  }

  if (!requireOAuthConfig(res)) return;

  try {
    const tokenResponse = await fetch('https://auth.deriv.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: pending.verifier,
        redirect_uri: redirectUri
      }),
      signal: AbortSignal.timeout(15_000)
    });
    const tokenData = await tokenResponse.json();
    const expiresIn = Number(tokenData.expires_in);
    if (!tokenResponse.ok || typeof tokenData.access_token !== 'string' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      console.error('Deriv OAuth exchange failed:', tokenData.error || tokenResponse.status);
      return res.redirect(`${frontendUrl}/workspace?deriv=error`);
    }

    if (!saveSession(res, tokenData.access_token, 'oauth', expiresIn * 1000)) {
      return res.status(503).send('The server has reached its active session limit. Try again later.');
    }
    return res.redirect(`${frontendUrl}/workspace?deriv=connected`);
  } catch (err) {
    console.error('Deriv OAuth callback failed:', err.message);
    return res.redirect(`${frontendUrl}/workspace?deriv=error`);
  }
});

app.post('/api/deriv/logout', requireSameOrigin, (req, res) => {
  clearDerivSession(req, res);
  res.json({ ok: true });
});

app.get('/api/bot-store', (_req, res) => {
  const botDirectory = path.join(__dirname, 'assets', 'bots', 'free-dbots');
  try {
    const bots = fs.readdirSync(botDirectory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.xml$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    res.json({ bots });
  } catch (error) {
    res.status(500).json({ error: 'Unable to load the local bot store.' });
  }
});

app.get('/translations/:language.json', (req, res) => {
  const language = req.params.language;
  if (!/^[a-z0-9_-]{2,12}$/i.test(language)) {
    return res.status(400).json({ error: 'Invalid language code.' });
  }

  const localePath = path.join(__dirname, 'translations', `${language.toLowerCase()}.json`);
  if (fs.existsSync(localePath)) return res.sendFile(localePath);
  return res.json({});
});

app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/signup', (_req, res) => res.sendFile(path.join(__dirname, 'signup.html')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'landing.html')));
app.get('/workspace', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.use('/bot-builder-app', (_req, res) => res.status(404).send('Not found'));
const builderStaticDirectory = `${path.join(__dirname, 'bot-builder', 'static')}${path.sep}`;
const builderChartDirectory = `${path.join(__dirname, 'bot-builder', 'js', 'smartcharts')}${path.sep}`;
app.use(express.static(path.join(__dirname, ''), {
  setHeaders(res, filePath) {
    const hasContentHash = /-[a-f0-9]{6,}\./i.test(path.basename(filePath));
    const isVersionedBuilderAsset =
      filePath.startsWith(builderStaticDirectory) ||
      (filePath.startsWith(builderChartDirectory) && hasContentHash);
    if (isVersionedBuilderAsset) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));
app.use((req, res) => {
  res.status(404).send('Not found');
});

const server = app.listen(port, () => {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] VISION.COM server running at http://localhost:${port}`);
  console.log(`[${timestamp}] Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`[${timestamp}] Deriv OAuth: ${isOAuthConfigured() ? 'configured' : 'needs setup'}`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});

module.exports = server;
