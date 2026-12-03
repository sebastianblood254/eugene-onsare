(function () {
  const symbols = ['R_10', 'R_25', 'R_50', 'R_75', 'R_100', '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V'];
  const accountModeKey = 'visionAccountMode';
  const publicFeedUrl = 'wss://api.derivws.com/trading/v1/options/ws/public';
  const marketHistory = new Map();
  const accountButtons = Array.from(document.querySelectorAll('[data-account-mode]'));
  const toast = document.getElementById('app-toast');
  let toastTimer;
  let socket;
  let reconnectTimer;
  let connectionTimer;
  let heartbeatTimer;
  let reconnectDelay = 1000;
  let heartbeatRequestId = 100;
  let manuallyClosed = false;
  const receivedSymbols = new Set();
  const failedSubscriptions = new Map();

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 4500);
  }

  function setAccountMode(mode) {
    const selectedMode = mode === 'real' ? 'real' : 'demo';
    localStorage.setItem(accountModeKey, selectedMode);
    accountButtons.forEach((button) => {
      const active = button.dataset.accountMode === selectedMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    const label = document.getElementById('account-label');
    const value = document.getElementById('account-value');
    const caption = document.getElementById('account-caption');
    const status = document.querySelector('.status-pill');
    const cta = document.getElementById('account-cta');
    if (selectedMode === 'real') {
      if (label) label.textContent = 'REAL ACCOUNT';
      if (value) value.textContent = 'View on Deriv';
      if (caption) caption.textContent = 'Your real balance stays in your Deriv account';
      if (status) {
        status.textContent = 'Not connected';
        status.className = 'status-pill real-pill';
      }
      if (cta) {
        cta.href = 'https://app.deriv.com/';
        cta.target = '_blank';
        cta.rel = 'noopener noreferrer';
        cta.innerHTML = 'Open Deriv securely <span aria-hidden="true">↗</span>';
      }
    } else {
      if (label) label.textContent = 'DEMO ACCOUNT';
      if (value) value.textContent = '$10,000.00';
      if (caption) caption.textContent = 'Demo funds · USD · not withdrawable';
      if (status) {
        status.textContent = 'Practice';
        status.className = 'status-pill demo-pill';
      }
      if (cta) {
        cta.href = 'trade.html';
        cta.removeAttribute('target');
        cta.removeAttribute('rel');
        cta.innerHTML = 'View markets <span aria-hidden="true">→</span>';
      }
    }
  }

  accountButtons.forEach((button) => {
    button.addEventListener('click', () => setAccountMode(button.dataset.accountMode));
  });
  setAccountMode(localStorage.getItem(accountModeKey));

  document.querySelectorAll('[data-demo-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const mode = localStorage.getItem(accountModeKey);
      if (mode === 'real') {
        showToast('Real orders are not handled here. Continue in your Deriv account using Open Deriv.');
        return;
      }
      showToast('Demo preview selected. This concept does not place orders; open Deriv to use its demo account.');
    });
  });

  document.querySelectorAll('[data-join-circle]').forEach((button) => {
    button.addEventListener('click', () => showToast('Community sign-up is a preview and is not connected to Deriv.'));
  });

  function setFeedStatus(message, state) {
    const status = document.getElementById('feed-status');
    const dot = document.querySelector('.status-dot');
    if (status) status.textContent = message;
    if (status) {
      status.classList.toggle('connected', state === 'connected');
      status.classList.toggle('error', state === 'error');
    }
    if (dot) dot.className = `status-dot${state ? ` ${state}` : ''}`;
  }

  function updateMarketStats(symbol, epoch) {
    const history = marketHistory.get(symbol) || [];
    const movementElements = document.querySelectorAll(`[data-market-movement="${symbol}"]`);
    const rangeElements = document.querySelectorAll(`[data-market-range="${symbol}"]`);
    const tickTime = document.querySelector(`[data-tick-time="${symbol}"]`);
    if (tickTime && Number.isFinite(epoch)) tickTime.textContent = new Date(epoch * 1000).toLocaleTimeString();
    if (history.length < 2) {
      movementElements.forEach((element) => { element.textContent = 'Collecting ticks'; });
      rangeElements.forEach((element) => { element.textContent = 'Collecting ticks'; });
      return;
    }

    const first = history[0];
    const latest = history[history.length - 1];
    const difference = latest - first;
    const percentage = first === 0 ? 0 : (difference / first) * 100;
    const movementText = `${difference >= 0 ? '+' : '−'}${Math.abs(difference).toFixed(4)} (${percentage >= 0 ? '+' : ''}${percentage.toFixed(3)}%)`;
    const range = Math.max(...history) - Math.min(...history);
    movementElements.forEach((element) => {
      element.textContent = movementText;
      element.dataset.direction = difference > 0 ? 'up' : difference < 0 ? 'down' : 'flat';
    });
    rangeElements.forEach((element) => { element.textContent = range.toFixed(4); });
  }

  function renderTick(tick) {
    const symbol = tick.symbol;
    const quote = Number(tick.quote);
    if (!symbols.includes(symbol) || !Number.isFinite(quote)) return;
    const history = marketHistory.get(symbol) || [];
    history.push(quote);
    if (history.length > 80) history.shift();
    marketHistory.set(symbol, history);

    document.querySelectorAll(`[data-symbol="${symbol}"]`).forEach((element) => {
      element.textContent = quote.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    });
    const epoch = Number(tick.epoch);
    const tickTime = Number.isFinite(epoch) ? new Date(epoch * 1000).toLocaleTimeString() : 'Time unavailable';
    document.querySelectorAll(`[data-tick-time="${symbol}"]`).forEach((element) => {
      element.textContent = tickTime;
    });
    updateMarketStats(symbol, epoch);
    receivedSymbols.add(symbol);
    if (failedSubscriptions.size) {
      const [failedSymbol, message] = failedSubscriptions.entries().next().value;
      setFeedStatus(`Deriv rejected ${failedSymbol}: ${message}`, 'error');
    } else if (receivedSymbols.size === symbols.length) {
      setFeedStatus(`Live ticks connected · ${receivedSymbols.size}/${symbols.length} markets`, 'connected');
    } else {
      setFeedStatus(`Receiving live ticks · ${receivedSymbols.size}/${symbols.length} markets`);
    }
  }

  function clearConnectionTimers() {
    window.clearTimeout(connectionTimer);
    window.clearInterval(heartbeatTimer);
    connectionTimer = null;
    heartbeatTimer = null;
  }

  function scheduleReconnect(message) {
    if (manuallyClosed) return;
    setFeedStatus(message, 'error');
    if (reconnectTimer) return;
    const delay = Math.round(reconnectDelay * (0.8 + Math.random() * 0.4));
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connectFeed();
    }, delay);
    reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  }

  function connectFeed() {
    if (manuallyClosed || !document.querySelector('[data-symbol]')) return;
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
    clearConnectionTimers();
    setFeedStatus('Connecting to Deriv…');
    try {
      socket = new WebSocket(publicFeedUrl);
    } catch (error) {
      scheduleReconnect('Market feed unavailable; retrying…');
      return;
    }

    const activeSocket = socket;
    const subscriptions = new Map();
    connectionTimer = window.setTimeout(() => {
      if (activeSocket.readyState !== WebSocket.CONNECTING) return;
      setFeedStatus('Market feed connection timed out; retrying…', 'error');
      activeSocket.close();
    }, 12000);

    activeSocket.addEventListener('open', () => {
      if (activeSocket !== socket || manuallyClosed) return;
      window.clearTimeout(connectionTimer);
      connectionTimer = null;
      reconnectDelay = 1000;
      receivedSymbols.clear();
      failedSubscriptions.clear();
      setFeedStatus(`Connected to Deriv · subscribing to ${symbols.length} markets…`);
      try {
        symbols.forEach((symbol, index) => {
          const reqId = index + 1;
          subscriptions.set(reqId, symbol);
          activeSocket.send(JSON.stringify({ ticks: symbol, subscribe: 1, req_id: reqId }));
        });
      } catch (error) {
        setFeedStatus(`Market subscriptions could not be sent: ${error.message}`, 'error');
        activeSocket.close();
        return;
      }
      heartbeatTimer = window.setInterval(() => {
        if (activeSocket.readyState === WebSocket.OPEN) {
          activeSocket.send(JSON.stringify({ ping: 1, req_id: heartbeatRequestId }));
          heartbeatRequestId += 1;
        }
      }, 45000);
    });
    activeSocket.addEventListener('message', (event) => {
      if (activeSocket !== socket) return;
      let response;
      try {
        response = JSON.parse(event.data);
      } catch (_error) {
        setFeedStatus('Received an unreadable market response; reconnecting…', 'error');
        activeSocket.close();
        return;
      }
      if (response.error) {
        const failedSymbol = subscriptions.get(Number(response.req_id));
        if (failedSymbol) failedSubscriptions.set(failedSymbol, response.error.message || 'subscription rejected');
        if (failedSymbol) {
          setFeedStatus(`Deriv rejected ${failedSymbol}: ${response.error.message || 'subscription rejected'}`, 'error');
        } else {
          setFeedStatus(`Deriv market feed error: ${response.error.message || 'request rejected'}`, 'error');
        }
        return;
      }
      if (response.msg_type === 'tick' && response.tick) renderTick(response.tick);
    });
    activeSocket.addEventListener('error', () => {
      if (activeSocket !== socket || manuallyClosed) return;
      setFeedStatus('Market feed connection failed; retrying…', 'error');
      activeSocket.close();
    });
    activeSocket.addEventListener('close', () => {
      if (activeSocket !== socket) return;
      clearConnectionTimers();
      if (manuallyClosed) return;
      socket = null;
      scheduleReconnect('Market feed disconnected; reconnecting…');
    });
  }

  connectFeed();
  window.addEventListener('pagehide', () => {
    manuallyClosed = true;
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
    clearConnectionTimers();
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  });
})();
