(() => {
  const tradeForm = document.getElementById('manual-trader-form');
  const accountContext = document.getElementById('manual-account-context');
  const manualSymbol = document.getElementById('manual-symbol');
  const manualContractType = document.getElementById('manual-contract-type');
  const manualTickCount = document.getElementById('manual-tick-count');
  const manualPrediction = document.getElementById('manual-prediction');
  const manualDigitDistribution = document.getElementById('manual-digit-distribution');
  const manualMovementChart = document.getElementById('manual-movement-chart');
  const quotePanel = document.getElementById('manual-quote');
  const quoteButton = document.getElementById('request-quote');
  const placeButton = document.getElementById('place-trade');
  const confirmation = document.getElementById('trade-confirm');
  const chartSymbol = document.getElementById('workspace-chart-symbol');
  const chartInterval = document.getElementById('workspace-chart-interval');
  const chartOverlay = document.getElementById('workspace-chart-overlay');
  const chartCanvas = document.getElementById('workspace-chart-canvas');
  const analysisSymbol = document.getElementById('analysis-symbol');
  const analysisTickCount = document.getElementById('analysis-tick-count');
  const analysisDigitGrid = document.getElementById('analysis-digit-grid');
  const analysisCurrentPrice = document.getElementById('analysis-current-price');
  const analysisSampleCount = document.getElementById('analysis-sample-count');
  const analysisLatestDigit = document.getElementById('analysis-latest-digit');
  let analysisTickSocket;
  let analysisReconnectTimer;
  let analysisConnectionTimer;
  let analysisHeartbeatTimer;
  let analysisReconnectDelay = 1000;
  let analysisGeneration = 0;
  let analysisActive = false;
  let analysisShouldReconnect = true;
  let analysisSamples = [];
  let analysisPipSize = 2;
  let analysisOverUnderDigit = 0;
  let analysisMatchDigit = 0;
  const analysisFrequencyRanks = [
    { name: 'most appearing', className: 'analysis-rank-most', color: '#34d399' },
    { name: 'second most', className: 'analysis-rank-second-most', color: '#8b5cf6' },
    { name: 'second least', className: 'analysis-rank-second-least', color: '#f59e0b' },
    { name: 'least appearing', className: 'analysis-rank-least', color: '#f43f5e' }
  ];
  let account = null;
  let manualTickSocket;
  let manualReconnectTimer;
  let manualConnectionTimer;
  let manualHeartbeatTimer;
  let manualReconnectDelay = 1000;
  let manualGeneration = 0;
  let manualActive = false;
  let manualShouldReconnect = true;
  let manualSamples = [];
  let manualMovementQuotes = [];
  let manualPipSize = 2;
  let manualHeartbeatRequestId = 100;
  let currentDigit = null;
  let currentQuote = null;
  let quoteTimer;
  let quoteRequestGeneration = 0;
  let chartSocket;
  let chartReconnectTimer;
  let chartReconnectDelay = 1000;
  let chartGeneration = 0;
  let chartActive = false;
  let chartShouldReconnect = true;
  let candles = [];
  let chartPipSize = 2;
  let chartHeartbeatTimer;
  let lastChartTickEpoch = null;
  const frequencyRanks = [
    { name: 'most', className: 'rank-most', color: '#34d399' },
    { name: 'second-most', className: 'rank-second-most', color: '#4595ff' },
    { name: 'second-least', className: 'rank-second-least', color: '#f4c542' },
    { name: 'least', className: 'rank-least', color: '#f06b72' }
  ];

  function setFeedback(element, message, state) {
    if (!element) return;
    element.textContent = message;
    if (state) element.dataset.state = state;
    else delete element.dataset.state;
  }

  async function requestJson(url, options) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options
    });
    let data;
    try {
      data = await response.json();
    } catch (_error) {
      throw new Error('The server returned an invalid response.');
    }
    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function updateConfirmation() {
    placeButton.disabled = !currentQuote || !confirmation.checked;
  }

  function setManualFeedStatus(message, state) {
    const status = document.getElementById('manual-feed-status');
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function inferPipSize(quote) {
    const fraction = String(quote).split('.')[1];
    return fraction ? fraction.length : 0;
  }

  function lastDigit(quote, pipSize) {
    const precision = Number.isInteger(pipSize) ? Math.min(Math.max(pipSize, 0), 8) : inferPipSize(quote);
    const scaledQuote = Math.round(Math.abs(Number(quote)) * (10 ** precision));
    return Number.isFinite(scaledQuote) ? scaledQuote % 10 : null;
  }

  function formatTick(quote) {
    return Number(quote).toLocaleString(undefined, {
      minimumFractionDigits: manualPipSize,
      maximumFractionDigits: manualPipSize
    });
  }

  function renderDigitDistribution() {
    const sampleCount = manualSamples.length;
    const counts = Array(10).fill(0);
    manualSamples.forEach((sample) => { counts[sample.digit] += 1; });
    const rankedDigits = counts.map((count, digit) => ({ digit, count }))
      .sort((left, right) => right.count - left.count || left.digit - right.digit);
    const rankByDigit = new Map();
    if (sampleCount) {
      [
        [rankedDigits[0], frequencyRanks[0]],
        [rankedDigits[1], frequencyRanks[1]],
        [rankedDigits[rankedDigits.length - 2], frequencyRanks[2]],
        [rankedDigits[rankedDigits.length - 1], frequencyRanks[3]]
      ].forEach(([item, rank]) => rankByDigit.set(item.digit, rank));
    }

    manualDigitDistribution.querySelectorAll('.digit-frequency').forEach((item) => {
      const digit = Number(item.dataset.digit);
      const percentage = sampleCount ? (counts[digit] / sampleCount) * 100 : 0;
      const rank = rankByDigit.get(digit);
      const ring = item.querySelector('.digit-ring');
      ring.style.setProperty('--digit-rate', `${percentage.toFixed(2)}%`);
      ring.style.setProperty('--digit-color', rank ? rank.color : '#8da1b7');
      item.classList.remove(...frequencyRanks.map((itemRank) => itemRank.className));
      if (rank) item.classList.add(rank.className);
      const fill = item.querySelector('.digit-frequency-fill');
      fill.style.width = `${percentage.toFixed(2)}%`;
      fill.style.backgroundColor = rank ? rank.color : '#586579';
      item.querySelector('.digit-percentage').textContent = sampleCount ? `${percentage.toFixed(2)}%` : '—';
      item.classList.toggle('is-current', digit === currentDigit);
      item.setAttribute('aria-label', `${digit}: ${sampleCount ? `${percentage.toFixed(2)} percent${rank ? `, ${rank.name} frequency` : ''}` : 'no tick data'}${digit === currentDigit ? ', current last digit' : ''}`);
    });
  }

  function drawManualMovement() {
    if (!manualMovementChart) return;
    const context = manualMovementChart.getContext('2d');
    if (!context) return;
    const rect = manualMovementChart.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    manualMovementChart.width = Math.max(1, Math.round(rect.width * ratio));
    manualMovementChart.height = Math.max(1, Math.round(rect.height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, rect.width, rect.height);
    const themeStyles = window.getComputedStyle(document.body);
    context.strokeStyle = themeStyles.getPropertyValue('--chart-grid-color').trim() || '#283244';
    context.lineWidth = 1;
    for (let row = 1; row < 4; row += 1) {
      const y = (rect.height / 4) * row;
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(rect.width, y);
      context.stroke();
    }

    if (manualMovementQuotes.length < 2) {
      context.fillStyle = themeStyles.getPropertyValue('--chart-label-color').trim() || '#8b94a6';
      context.font = '11px sans-serif';
      context.textAlign = 'center';
      context.fillText('Waiting for live price movement…', rect.width / 2, rect.height / 2);
      return;
    }

    const min = Math.min(...manualMovementQuotes);
    const max = Math.max(...manualMovementQuotes);
    const range = max - min || Math.abs(max) * 0.0001 || 1;
    context.beginPath();
    manualMovementQuotes.forEach((quote, index) => {
      const x = 4 + (index / (manualMovementQuotes.length - 1)) * (rect.width - 8);
      const y = rect.height - 5 - ((quote - min) / range) * (rect.height - 10);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    const lastMove = manualMovementQuotes[manualMovementQuotes.length - 1] - manualMovementQuotes[manualMovementQuotes.length - 2];
    context.strokeStyle = lastMove >= 0 ? '#34d399' : '#f06b72';
    context.lineWidth = 2;
    context.stroke();
  }

  function renderMarketMovement() {
    const movement = document.getElementById('manual-movement-summary');
    const symbolLabel = manualSymbol.options[manualSymbol.selectedIndex].text;
    document.getElementById('manual-movement-symbol').textContent = symbolLabel;
    const previous = manualMovementQuotes[manualMovementQuotes.length - 2];
    const latest = manualMovementQuotes[manualMovementQuotes.length - 1];
    if (!movement || previous === undefined || latest === undefined) {
      if (movement) {
        movement.textContent = 'Waiting for tick movement';
        movement.dataset.direction = 'flat';
      }
      drawManualMovement();
      return;
    }

    const difference = latest - previous;
    const direction = difference > 0 ? 'up' : difference < 0 ? 'down' : 'flat';
    const percentage = previous === 0 ? 0 : (difference / previous) * 100;
    const arrow = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '•';
    const formattedDifference = Math.abs(difference).toFixed(manualPipSize);
    movement.dataset.direction = direction;
    movement.textContent = `${arrow} ${direction === 'up' ? '+' : direction === 'down' ? '−' : ''}${formattedDifference} (${percentage >= 0 ? '+' : ''}${percentage.toFixed(4)}%) since previous tick`;
    drawManualMovement();
  }

  function showCurrentTick(quote, pipSize) {
    if (!Number.isFinite(Number(quote))) return;
    if (Number.isInteger(pipSize)) manualPipSize = Math.min(Math.max(pipSize, 0), 8);
    else manualPipSize = inferPipSize(quote);
    currentDigit = lastDigit(quote, manualPipSize);
    document.getElementById('manual-current-tick').textContent = formatTick(quote);
    renderDigitDistribution();
    renderMarketMovement();
  }

  function closeManualTickSocket() {
    window.clearTimeout(manualReconnectTimer);
    window.clearTimeout(manualConnectionTimer);
    window.clearInterval(manualHeartbeatTimer);
    manualReconnectTimer = null;
    manualConnectionTimer = null;
    manualHeartbeatTimer = null;
    if (manualTickSocket && manualTickSocket.readyState < window.WebSocket.CLOSING) manualTickSocket.close();
    manualTickSocket = null;
  }

  function addManualSample(quote, epoch, pipSize) {
    if (!Number.isFinite(Number(quote))) return;
    if (Number.isInteger(pipSize)) manualPipSize = Math.min(Math.max(pipSize, 0), 8);
    const digit = lastDigit(quote, manualPipSize);
    if (digit === null) return;
    manualSamples.push({ digit, epoch: Number(epoch), quote: String(quote) });
    manualMovementQuotes.push(Number(quote));
    if (manualMovementQuotes.length > 80) manualMovementQuotes.shift();
    const sampleLimit = Number(manualTickCount.value) || 1000;
    if (manualSamples.length > sampleLimit) manualSamples.splice(0, manualSamples.length - sampleLimit);
    showCurrentTick(quote, manualPipSize);
    setManualFeedStatus(`Live ticks connected · ${manualSamples.length.toLocaleString()} of ${sampleLimit.toLocaleString()} ticks`, 'connected');
  }

  function startManualTickFeed() {
    closeManualTickSocket();
    manualGeneration += 1;
    const generation = manualGeneration;
    manualSamples = [];
    manualMovementQuotes = [];
    currentDigit = null;
    manualPipSize = 2;
    document.getElementById('manual-current-tick').textContent = '—';
    renderDigitDistribution();
    renderMarketMovement();
    if (!manualActive) return;

    manualShouldReconnect = true;
    const sampleLimit = Number(manualTickCount.value) || 1000;
    setManualFeedStatus(`Loading ${sampleLimit.toLocaleString()} recent ticks…`);
    try {
      manualTickSocket = new window.WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
    } catch (error) {
      setManualFeedStatus(`Could not start the Deriv tick connection: ${error.message}`, 'error');
      scheduleManualReconnect(generation);
      return;
    }

    const activeSocket = manualTickSocket;
    manualConnectionTimer = window.setTimeout(() => {
      if (activeSocket.readyState === window.WebSocket.CONNECTING) {
        setManualFeedStatus('Deriv tick connection timed out; retrying…', 'error');
        activeSocket.close();
      }
    }, 12000);
    activeSocket.addEventListener('open', () => {
      if (generation !== manualGeneration) return;
      window.clearTimeout(manualConnectionTimer);
      manualConnectionTimer = null;
      try {
        activeSocket.send(JSON.stringify({
          ticks_history: manualSymbol.value,
          end: 'latest',
          count: sampleLimit,
          style: 'ticks',
          subscribe: 1,
          req_id: 1
        }));
      } catch (error) {
        setManualFeedStatus(`Could not request Deriv tick history: ${error.message}`, 'error');
        activeSocket.close();
        return;
      }
      manualHeartbeatTimer = window.setInterval(() => {
        if (generation === manualGeneration && activeSocket.readyState === window.WebSocket.OPEN) {
          try {
            activeSocket.send(JSON.stringify({ ping: 1, req_id: manualHeartbeatRequestId }));
            manualHeartbeatRequestId += 1;
          } catch (error) {
            setManualFeedStatus(`Deriv tick connection interrupted: ${error.message}`, 'error');
            activeSocket.close();
          }
        }
      }, 45000);
    });
    activeSocket.addEventListener('message', (event) => {
      if (generation !== manualGeneration || activeSocket !== manualTickSocket) return;
      let response;
      try {
        response = JSON.parse(event.data);
      } catch (error) {
        setManualFeedStatus(`Deriv returned an unreadable tick response: ${error.message}`, 'error');
        activeSocket.close();
        return;
      }
      if (response.error) {
        setManualFeedStatus(`Deriv tick error: ${response.error.message || 'request rejected'}`, 'error');
        activeSocket.close();
        return;
      }
      if (response.history && Array.isArray(response.history.prices)) {
        manualReconnectDelay = 1000;
        const prices = response.history.prices;
        const times = Array.isArray(response.history.times) ? response.history.times : [];
        const latestPrice = prices[prices.length - 1];
        manualPipSize = Number.isInteger(response.pip_size) ? response.pip_size : inferPipSize(latestPrice);
        manualSamples = prices.slice(-sampleLimit).map((price, index) => ({
          digit: lastDigit(price, manualPipSize),
          epoch: Number(times[Math.max(0, prices.length - Math.min(sampleLimit, prices.length) + index)]),
          quote: String(price)
        })).filter((sample) => sample.digit !== null);
        manualMovementQuotes = manualSamples.slice(-80).map((sample) => Number(sample.quote)).filter(Number.isFinite);
        if (latestPrice !== undefined) showCurrentTick(latestPrice, manualPipSize);
        const count = manualSamples.length.toLocaleString();
        setManualFeedStatus(`Live ticks connected · ${count} of ${sampleLimit.toLocaleString()} ticks`, 'connected');
        renderDigitDistribution();
      } else if (response.tick && response.tick.symbol === manualSymbol.value) {
        addManualSample(response.tick.quote, response.tick.epoch, response.tick.pip_size);
      }
    });
    activeSocket.addEventListener('error', () => {
      if (generation === manualGeneration) setManualFeedStatus('Tick connection interrupted; reconnecting…', 'error');
    });
    activeSocket.addEventListener('close', () => {
      if (generation !== manualGeneration || !manualActive || !manualShouldReconnect) return;
      window.clearTimeout(manualConnectionTimer);
      window.clearInterval(manualHeartbeatTimer);
      manualConnectionTimer = null;
      manualHeartbeatTimer = null;
      if (activeSocket === manualTickSocket) manualTickSocket = null;
      scheduleManualReconnect(generation);
    });
  }

  function scheduleManualReconnect(generation) {
    if (generation !== manualGeneration || !manualActive || !manualShouldReconnect || manualReconnectTimer) return;
    setManualFeedStatus('Tick feed unavailable; reconnecting…', 'error');
    const delay = Math.round(manualReconnectDelay * (0.8 + Math.random() * 0.4));
    manualReconnectTimer = window.setTimeout(() => {
      manualReconnectTimer = null;
      if (generation === manualGeneration && manualActive && manualShouldReconnect) startManualTickFeed();
    }, delay);
    manualReconnectDelay = Math.min(manualReconnectDelay * 2, 30_000);
  }

  function setAnalysisStatus(message, state) {
    const status = document.getElementById('analysis-feed-status');
    if (!status) return;
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function getAnalysisCounts() {
    const counts = Array(10).fill(0);
    analysisSamples.forEach((sample) => { counts[sample.digit] += 1; });
    return counts;
  }

  function setAnalysisMetric(valueId, barId, count, total) {
    const value = document.getElementById(valueId);
    const bar = document.getElementById(barId);
    const percentage = total ? (count / total) * 100 : null;
    value.textContent = percentage === null ? '—' : `${percentage.toFixed(1)}%`;
    bar.style.width = percentage === null ? '0%' : `${Math.max(0, Math.min(100, percentage))}%`;
  }

  function renderAnalysisSequence(containerId, values, labels) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const chips = values.slice(-8).map((value) => {
      const chip = document.createElement('span');
      chip.className = `analysis-sequence-chip analysis-chip-${value}`;
      chip.textContent = labels[value];
      chip.title = value;
      return chip;
    });
    container.replaceChildren(...chips);
  }

  function analysisStreak(values) {
    if (!values.length) return null;
    const latest = values[values.length - 1];
    let count = 0;
    for (let index = values.length - 1; index >= 0 && values[index] === latest; index -= 1) count += 1;
    return { latest, count };
  }

  function updateAnalysisBadge(elementId, values, labels) {
    const badge = document.getElementById(elementId);
    const streak = analysisStreak(values);
    badge.textContent = streak ? `${streak.count}× ${labels[streak.latest]}` : 'Waiting';
  }

  function renderAnalysis() {
    const total = analysisSamples.length;
    const limit = Number(analysisTickCount.value) || 1000;
    const counts = getAnalysisCounts();
    const rankedDigits = counts.map((count, digit) => ({ count, digit }))
      .sort((left, right) => right.count - left.count || left.digit - right.digit);
    const ranks = new Map();
    if (total) {
      [
        [rankedDigits[0], analysisFrequencyRanks[0]],
        [rankedDigits[1], analysisFrequencyRanks[1]],
        [rankedDigits[rankedDigits.length - 2], analysisFrequencyRanks[2]],
        [rankedDigits[rankedDigits.length - 1], analysisFrequencyRanks[3]]
      ].forEach(([item, rank]) => ranks.set(item.digit, rank));
    }

    const latest = analysisSamples[total - 1];
    analysisDigitGrid.querySelectorAll('[data-analysis-digit]').forEach((item) => {
      const digit = Number(item.dataset.analysisDigit);
      const percentage = total ? (counts[digit] / total) * 100 : 0;
      const rank = ranks.get(digit);
      const ring = item.querySelector('.analysis-digit-ring');
      ring.style.setProperty('--analysis-rate', `${percentage.toFixed(2)}%`);
      ring.style.setProperty('--analysis-color', rank ? rank.color : '#94a3b8');
      item.classList.remove(...analysisFrequencyRanks.map((itemRank) => itemRank.className));
      if (rank) item.classList.add(rank.className);
      item.classList.toggle('is-current', Boolean(latest && latest.digit === digit));
      item.querySelector('.analysis-digit-ring span').textContent = total ? `${percentage.toFixed(1)}%` : '—';
      item.querySelector('small').textContent = latest && latest.digit === digit ? 'Latest' : '';
      item.setAttribute('aria-label', `${digit}: ${total ? `${percentage.toFixed(1)} percent${rank ? `, ${rank.name}` : ''}` : 'no tick data'}${latest && latest.digit === digit ? ', latest digit' : ''}`);
    });

    analysisCurrentPrice.textContent = latest
      ? Number(latest.quote).toLocaleString(undefined, {
        minimumFractionDigits: analysisPipSize,
        maximumFractionDigits: analysisPipSize
      })
      : '—';
    analysisSampleCount.textContent = `${total.toLocaleString()} / ${limit.toLocaleString()} ticks`;
    analysisLatestDigit.textContent = latest ? `Latest digit ${latest.digit}` : 'Latest digit —';

    const overUnderValues = analysisSamples.map((sample) => (
      sample.digit > analysisOverUnderDigit ? 'over'
        : sample.digit < analysisOverUnderDigit ? 'under' : 'equal'
    ));
    const overCount = overUnderValues.filter((value) => value === 'over').length;
    const underCount = overUnderValues.filter((value) => value === 'under').length;
    setAnalysisMetric('analysis-over-rate', 'analysis-over-bar', overCount, total);
    setAnalysisMetric('analysis-under-rate', 'analysis-under-bar', underCount, total);
    updateAnalysisBadge('analysis-over-under-result', overUnderValues, {
      over: 'Over', under: 'Under', equal: 'Equal'
    });
    renderAnalysisSequence('analysis-over-under-sequence', overUnderValues, {
      over: 'O', under: 'U', equal: '='
    });

    const matchValues = analysisSamples.map((sample) => (
      sample.digit === analysisMatchDigit ? 'match' : 'differ'
    ));
    const matchCount = matchValues.filter((value) => value === 'match').length;
    setAnalysisMetric('analysis-match-rate', 'analysis-match-bar', matchCount, total);
    setAnalysisMetric('analysis-differ-rate', 'analysis-differ-bar', total - matchCount, total);
    updateAnalysisBadge('analysis-match-result', matchValues, { match: 'Match', differ: 'Differ' });
    renderAnalysisSequence('analysis-match-sequence', matchValues, { match: 'M', differ: 'D' });

    const evenCount = analysisSamples.filter((sample) => sample.digit % 2 === 0).length;
    const oddCount = total - evenCount;
    const parityValues = analysisSamples.map((sample) => sample.digit % 2 === 0 ? 'even' : 'odd');
    setAnalysisMetric('analysis-even-rate', 'analysis-even-bar', evenCount, total);
    setAnalysisMetric('analysis-odd-rate', 'analysis-odd-bar', oddCount, total);
    updateAnalysisBadge('analysis-even-odd-result', parityValues, { even: 'Even', odd: 'Odd' });
    renderAnalysisSequence('analysis-even-odd-sequence', parityValues, { even: 'E', odd: 'O' });

    const riseFallValues = analysisSamples.slice(1).map((sample, index) => {
      const previous = analysisSamples[index].price;
      return sample.price > previous ? 'rise' : sample.price < previous ? 'fall' : 'flat';
    });
    const riseCount = riseFallValues.filter((value) => value === 'rise').length;
    const fallCount = riseFallValues.filter((value) => value === 'fall').length;
    const directionalCount = riseCount + fallCount;
    setAnalysisMetric('analysis-rise-rate', 'analysis-rise-bar', riseCount, directionalCount);
    setAnalysisMetric('analysis-fall-rate', 'analysis-fall-bar', fallCount, directionalCount);
    updateAnalysisBadge('analysis-rise-fall-result', riseFallValues, {
      rise: 'Rise', fall: 'Fall', flat: 'Flat'
    });
    renderAnalysisSequence('analysis-rise-fall-sequence', riseFallValues, {
      rise: 'R', fall: 'F', flat: '−'
    });

  }

  function updateAnalysisPicker(container, selectedDigit) {
    container.querySelectorAll('button[data-digit]').forEach((button) => {
      const selected = Number(button.dataset.digit) === selectedDigit;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  function initializeAnalysisPicker(container, selectDigit) {
    const buttons = Array.from({ length: 10 }, (_item, digit) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.digit = String(digit);
      button.textContent = String(digit);
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => selectDigit(digit));
      return button;
    });
    container.replaceChildren(...buttons);
  }

  function loadAnalysisMarkets(activeSymbols) {
    if (!Array.isArray(activeSymbols) || !activeSymbols.length) {
      setAnalysisStatus('Deriv returned no active markets; listed markets remain available.', 'error');
      return;
    }
    const currentSymbol = analysisSymbol.value;
    const markets = new Map();
    activeSymbols.forEach((item) => {
      const symbol = item.underlying_symbol || item.symbol;
      if (typeof symbol !== 'string' || !symbol) return;
      const name = item.underlying_symbol_name || item.display_name || symbol;
      const marketState = Number(item.is_trading_suspended) === 1
        ? ' · Suspended'
        : Number(item.exchange_is_open) === 0 ? ' · Closed' : '';
      markets.set(symbol, { name, label: `${name} · ${symbol}${marketState}` });
    });
    const options = Array.from(markets.entries())
      .sort((left, right) => left[1].name.localeCompare(right[1].name))
      .map(([symbol, market]) => {
        const option = document.createElement('option');
        option.value = symbol;
        option.textContent = market.label;
        return option;
      });
    if (!options.length) {
      setAnalysisStatus('Deriv returned no usable symbols; listed markets remain available.', 'error');
      return;
    }
    const selectedSymbol = markets.has(currentSymbol)
      ? currentSymbol
      : markets.has('1HZ100V') ? '1HZ100V' : options[0].value;
    analysisSymbol.replaceChildren(...options);
    analysisSymbol.value = selectedSymbol;
    if (selectedSymbol !== currentSymbol && analysisActive) startAnalysisFeed();
  }

  function closeAnalysisSocket() {
    window.clearTimeout(analysisReconnectTimer);
    window.clearTimeout(analysisConnectionTimer);
    window.clearInterval(analysisHeartbeatTimer);
    analysisReconnectTimer = null;
    analysisConnectionTimer = null;
    analysisHeartbeatTimer = null;
    const socket = analysisTickSocket;
    analysisTickSocket = null;
    if (socket && socket.readyState < window.WebSocket.CLOSING) socket.close();
  }

  function addAnalysisTick(tick, generation) {
    const quote = Number(tick.quote);
    const epoch = Number(tick.epoch);
    if (!Number.isFinite(quote) || !Number.isFinite(epoch)) return;
    if (Number.isInteger(tick.pip_size)) {
      analysisPipSize = Math.min(Math.max(tick.pip_size, 0), 8);
      analysisSamples.forEach((sample) => {
        sample.digit = lastDigit(sample.quote, analysisPipSize);
      });
    }
    const sample = {
      digit: lastDigit(tick.quote, analysisPipSize),
      epoch,
      quote: String(tick.quote),
      price: quote
    };
    if (sample.digit === null) return;
    analysisSamples.push(sample);
    const limit = Number(analysisTickCount.value) || 1000;
    if (analysisSamples.length > limit) analysisSamples.splice(0, analysisSamples.length - limit);
    renderAnalysis();
    if (generation === analysisGeneration) {
      setAnalysisStatus(`Live Deriv ticks connected · ${analysisSamples.length.toLocaleString()} of ${limit.toLocaleString()} ticks`, 'connected');
    }
  }

  function startAnalysisFeed() {
    analysisGeneration += 1;
    const generation = analysisGeneration;
    closeAnalysisSocket();
    analysisSamples = [];
    analysisPipSize = 2;
    renderAnalysis();
    if (!analysisActive) return;

    analysisShouldReconnect = true;
    const limit = Number(analysisTickCount.value) || 1000;
    setAnalysisStatus(`Connecting to Deriv · loading ${limit.toLocaleString()} recent ticks…`);
    try {
      analysisTickSocket = new window.WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
    } catch (error) {
      setAnalysisStatus(`Could not start the Deriv feed: ${error.message}`, 'error');
      scheduleAnalysisReconnect(generation);
      return;
    }

    const activeSocket = analysisTickSocket;
    analysisConnectionTimer = window.setTimeout(() => {
      if (activeSocket.readyState === window.WebSocket.CONNECTING) {
        setAnalysisStatus('Deriv tick connection timed out; retrying…', 'error');
        activeSocket.close();
      }
    }, 12000);
    activeSocket.addEventListener('open', () => {
      if (generation !== analysisGeneration) return;
      window.clearTimeout(analysisConnectionTimer);
      analysisConnectionTimer = null;
      analysisReconnectDelay = 1000;
      try {
        activeSocket.send(JSON.stringify({
          ticks_history: analysisSymbol.value,
          end: 'latest',
          count: limit,
          style: 'ticks',
          subscribe: 1,
          req_id: 1
        }));
        activeSocket.send(JSON.stringify({ active_symbols: 'brief', req_id: 2 }));
      } catch (error) {
        setAnalysisStatus(`Could not request Deriv tick data: ${error.message}`, 'error');
        activeSocket.close();
        return;
      }
      analysisHeartbeatTimer = window.setInterval(() => {
        if (generation === analysisGeneration && activeSocket.readyState === window.WebSocket.OPEN) {
          try {
            activeSocket.send(JSON.stringify({ ping: 1, req_id: 100 }));
          } catch (error) {
            setAnalysisStatus(`Deriv tick connection interrupted: ${error.message}`, 'error');
            activeSocket.close();
          }
        }
      }, 45000);
    });
    activeSocket.addEventListener('message', (event) => {
      if (generation !== analysisGeneration || activeSocket !== analysisTickSocket) return;
      let response;
      try {
        response = JSON.parse(event.data);
      } catch (_error) {
        setAnalysisStatus('Deriv returned an unreadable tick response.', 'error');
        activeSocket.close();
        return;
      }
      if (response.error) {
        if (response.echo_req && response.echo_req.active_symbols) {
          setAnalysisStatus(`Market list unavailable: ${response.error.message || 'request rejected'} · using listed markets`, 'error');
          return;
        }
        setAnalysisStatus(`Deriv tick error: ${response.error.message || 'request rejected'}`, 'error');
        activeSocket.close();
        return;
      }
      if (Array.isArray(response.active_symbols)) loadAnalysisMarkets(response.active_symbols);
      if (response.history && Array.isArray(response.history.prices)) {
        const prices = response.history.prices;
        const times = Array.isArray(response.history.times) ? response.history.times : [];
        const firstIndex = Math.max(0, prices.length - limit);
        analysisPipSize = Number.isInteger(response.pip_size)
          ? Math.min(Math.max(response.pip_size, 0), 8)
          : inferPipSize(prices[prices.length - 1]);
        analysisSamples = prices.slice(firstIndex).map((price, index) => ({
          digit: lastDigit(price, analysisPipSize),
          epoch: Number(times[firstIndex + index]),
          quote: String(price),
          price: Number(price)
        })).filter((sample) => sample.digit !== null
          && Number.isFinite(sample.epoch) && Number.isFinite(sample.price));
        if (!analysisSamples.length) {
          setAnalysisStatus('Deriv returned no usable tick history for this market.', 'error');
          return;
        }
        analysisReconnectDelay = 1000;
        renderAnalysis();
        setAnalysisStatus(`Historical sample loaded · ${analysisSamples.length.toLocaleString()} of ${limit.toLocaleString()} ticks · waiting for live updates`, 'connected');
      }
      if (response.msg_type === 'tick' && response.tick
          && response.tick.symbol === analysisSymbol.value) {
        addAnalysisTick(response.tick, generation);
      }
    });
    activeSocket.addEventListener('error', () => {
      if (generation === analysisGeneration) setAnalysisStatus('Deriv tick connection interrupted; retrying…', 'error');
    });
    activeSocket.addEventListener('close', () => {
      if (generation !== analysisGeneration || !analysisActive || !analysisShouldReconnect) return;
      window.clearTimeout(analysisConnectionTimer);
      window.clearInterval(analysisHeartbeatTimer);
      analysisConnectionTimer = null;
      analysisHeartbeatTimer = null;
      if (activeSocket === analysisTickSocket) analysisTickSocket = null;
      scheduleAnalysisReconnect(generation);
    });
  }

  function scheduleAnalysisReconnect(generation) {
    if (generation !== analysisGeneration || !analysisActive || !analysisShouldReconnect || analysisReconnectTimer) return;
    setAnalysisStatus('Tick feed unavailable; reconnecting…', 'error');
    const delay = Math.round(analysisReconnectDelay * (0.8 + Math.random() * 0.4));
    analysisReconnectTimer = window.setTimeout(() => {
      analysisReconnectTimer = null;
      if (generation === analysisGeneration && analysisActive && analysisShouldReconnect) startAnalysisFeed();
    }, delay);
    analysisReconnectDelay = Math.min(analysisReconnectDelay * 2, 30000);
  }

  function clearQuote(message) {
    currentQuote = null;
    window.clearInterval(quoteTimer);
    quotePanel.hidden = true;
    confirmation.checked = false;
    updateConfirmation();
    if (message) setFeedback(document.getElementById('manual-trader-status'), message);
  }

  async function loadAccount() {
    accountContext.dataset.state = '';
    accountContext.textContent = 'Checking the connected Deriv account…';
    quoteButton.disabled = true;
    try {
      account = await requestJson('/api/deriv/trade/account');
      accountContext.dataset.state = 'connected';
      accountContext.textContent = `Demo account connected · Currency: ${account.currency}. Orders are restricted to this demo account.`;
      quoteButton.disabled = false;
      setFeedback(document.getElementById('manual-trader-status'), '');
    } catch (error) {
      account = null;
      accountContext.dataset.state = 'error';
      accountContext.textContent = error.status === 401
        ? 'Not connected. Use Log in or Use API token in the top bar to authorize your Deriv account.'
        : error.message;
      setFeedback(document.getElementById('manual-trader-status'), error.message, 'error');
    }
  }

  function formatMoney(value, currency) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return 'Unavailable';
    return `${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 8 })} ${currency}`;
  }

  function renderQuote(quote) {
    const details = document.getElementById('quote-details');
    details.replaceChildren();
    const direction = quote.contractType === 'DIGITOVER' ? 'Over' : 'Under';
    [
      ['Account', `Demo · ${quote.currency}`],
      ['Market', quote.symbol],
      ['Trade type', `${direction} ${quote.prediction}`],
      ['Stake', formatMoney(quote.amount, quote.currency)],
      ['Duration', `${quote.duration} ${quote.durationUnit}`],
      ['Purchase price', formatMoney(quote.askPrice, quote.currency)],
      ['Potential payout', formatMoney(quote.payout, quote.currency)]
    ].forEach(([label, value]) => {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      details.append(term, description);
    });

    document.getElementById('trade-confirm-copy').textContent =
      'I confirm this purchase is for my Deriv demo account and understand the stake can be lost.';
    document.getElementById('quote-longcode').textContent = quote.longcode;
    quotePanel.hidden = false;
    confirmation.checked = false;
    setFeedback(document.getElementById('manual-trader-status'), '');
    updateConfirmation();
    const expiry = document.getElementById('quote-expiry');
    const updateExpiry = () => {
      const secondsLeft = Math.max(0, Math.ceil((quote.expiresAt - Date.now()) / 1000));
      expiry.textContent = secondsLeft ? `Expires in ${secondsLeft}s` : 'Quote expired';
      if (!secondsLeft) clearQuote('Quote expired. Request a fresh quote before placing an order.');
    };
    updateExpiry();
    quoteTimer = window.setInterval(updateExpiry, 1000);
  }

  function updatePredictionOptions() {
    const over = manualContractType.value === 'DIGITOVER';
    const impossibleDigit = over ? '9' : '0';
    manualPrediction.querySelectorAll('option').forEach((option) => {
      option.disabled = option.value === impossibleDigit;
    });
    if (manualPrediction.value === impossibleDigit) {
      manualPrediction.value = over ? '8' : '1';
    }
  }

  if (tradeForm) {
    updatePredictionOptions();
    tradeForm.addEventListener('change', (event) => {
      if (event.target !== confirmation) {
        quoteRequestGeneration += 1;
        if (currentQuote) clearQuote('Order details changed. Request a fresh quote.');
      }
    });
    tradeForm.addEventListener('input', (event) => {
      if (event.target !== confirmation) {
        quoteRequestGeneration += 1;
        if (currentQuote) clearQuote('Order details changed. Request a fresh quote.');
      }
    });
    manualContractType.addEventListener('change', updatePredictionOptions);
    manualSymbol.addEventListener('change', startManualTickFeed);
    manualTickCount.addEventListener('change', startManualTickFeed);
    tradeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearQuote();
      const requestGeneration = ++quoteRequestGeneration;
      const formData = new FormData(tradeForm);
      setFeedback(document.getElementById('manual-trader-status'), 'Requesting a live Deriv proposal…');
      quoteButton.disabled = true;
      try {
        const proposal = await requestJson('/api/deriv/trade/proposal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: formData.get('symbol'),
            contractType: formData.get('contractType'),
            prediction: Number(formData.get('prediction')),
            amount: Number(formData.get('amount')),
            duration: Number(formData.get('duration'))
          })
        });
        if (requestGeneration !== quoteRequestGeneration) {
          setFeedback(document.getElementById('manual-trader-status'), 'Order details changed while the quote was loading. Request a fresh quote.', 'error');
          return;
        }
        currentQuote = proposal;
        renderQuote(proposal);
        setFeedback(document.getElementById('manual-trader-status'), 'Quote ready. Review all details before confirming.', 'success');
      } catch (error) {
        setFeedback(document.getElementById('manual-trader-status'), error.message, 'error');
      } finally {
        quoteButton.disabled = !account;
      }
    });
    confirmation.addEventListener('change', updateConfirmation);
    placeButton.addEventListener('click', async () => {
      if (!currentQuote || !confirmation.checked) return;
      const quoteToBuy = currentQuote;
      currentQuote = null;
      window.clearInterval(quoteTimer);
      placeButton.disabled = true;
      quoteButton.disabled = true;
      setFeedback(document.getElementById('manual-trader-status'), 'Submitting this order to Deriv…');
      try {
        const result = await requestJson('/api/deriv/trade/buy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quoteId: quoteToBuy.quoteId,
            confirm: true
          })
        });
        quotePanel.hidden = true;
        const price = formatMoney(result.buyPrice, quoteToBuy.currency);
        setFeedback(document.getElementById('manual-trader-status'), `Order confirmed · Contract ${result.contractId} · Purchase price ${price}.`, 'success');
      } catch (error) {
        quotePanel.hidden = true;
        setFeedback(document.getElementById('manual-trader-status'), error.message, 'error');
      } finally {
        confirmation.checked = false;
        quoteButton.disabled = !account;
      }
    });
  }

  function setChartStatus(message, state) {
    const status = document.getElementById('workspace-chart-status');
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function chartMarketLabel(symbol) {
    const selectedOption = chartSymbol.options[chartSymbol.selectedIndex];
    if (selectedOption && selectedOption.value === symbol) return selectedOption.textContent;
    const labels = {
      R_10: 'Volatility 10 Index',
      R_25: 'Volatility 25 Index',
      R_50: 'Volatility 50 Index',
      R_75: 'Volatility 75 Index',
      R_100: 'Volatility 100 Index',
      '1HZ10V': 'Volatility 10 (1s) Index',
      '1HZ25V': 'Volatility 25 (1s) Index',
      '1HZ50V': 'Volatility 50 (1s) Index',
      '1HZ75V': 'Volatility 75 (1s) Index',
      '1HZ100V': 'Volatility 100 (1s) Index'
    };
    return `${labels[symbol] || symbol} · ${symbol}`;
  }

  function setChartMarketStatus(message, state) {
    const status = document.getElementById('workspace-chart-market-status');
    if (!status) return;
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function loadChartMarkets(activeSymbols) {
    if (!Array.isArray(activeSymbols) || !activeSymbols.length) {
      setChartMarketStatus('Deriv returned no active markets; the listed synthetic indices remain available.', 'error');
      return;
    }

    const currentSymbol = chartSymbol.value;
    const markets = new Map();
    activeSymbols.forEach((item) => {
      const symbol = item.underlying_symbol || item.symbol;
      if (typeof symbol !== 'string' || !symbol) return;
      const name = item.underlying_symbol_name || item.display_name || symbol;
      const marketState = Number(item.is_trading_suspended) === 1
        ? ' · Suspended'
        : Number(item.exchange_is_open) === 0 ? ' · Closed' : '';
      markets.set(symbol, { name, label: `${name} · ${symbol}${marketState}` });
    });

    const options = Array.from(markets.entries())
      .sort((left, right) => left[1].name.localeCompare(right[1].name))
      .map(([symbol, market]) => {
        const option = document.createElement('option');
        option.value = symbol;
        option.textContent = market.label;
        return option;
      });
    if (!options.length) {
      setChartMarketStatus('Deriv returned no usable market symbols; the listed synthetic indices remain available.', 'error');
      return;
    }

    const selectedSymbol = markets.has(currentSymbol) ? currentSymbol : options[0].value;
    chartSymbol.replaceChildren(...options);
    chartSymbol.value = selectedSymbol;
    setChartMarketStatus(`${options.length} Deriv markets loaded from the active-symbol feed.`);
    if (selectedSymbol !== currentSymbol && chartActive) startChartFeed();
  }

  function formatChartPrice(value) {
    return Number(value).toLocaleString(undefined, {
      minimumFractionDigits: chartPipSize,
      maximumFractionDigits: chartPipSize
    });
  }

  function loadChartHistory(historyCandles, pipSize) {
    if (!Array.isArray(historyCandles)) return;
    if (Number.isInteger(pipSize)) chartPipSize = Math.min(Math.max(pipSize, 0), 8);
    candles = historyCandles.map((item) => ({
      epoch: Number(item.epoch),
      open: Number(item.open),
      high: Number(item.high),
      low: Number(item.low),
      close: Number(item.close)
    })).filter((item) => [item.epoch, item.open, item.high, item.low, item.close].every(Number.isFinite))
      .sort((left, right) => left.epoch - right.epoch)
      .slice(-100);
    updateChartSummary();
    drawCandles();
  }

  function addLiveChartTick(tick) {
    const price = Number(tick.quote);
    const tickEpoch = Number(tick.epoch);
    const interval = Number(chartInterval.value);
    if (!Number.isFinite(price) || !Number.isFinite(tickEpoch) || !Number.isFinite(interval) || interval <= 0) return;
    lastChartTickEpoch = tickEpoch;
    const epoch = Math.floor(tickEpoch / interval) * interval;
    const candle = { epoch, open: price, high: price, low: price, close: price };
    const existingIndex = candles.findIndex((entry) => entry.epoch === candle.epoch);
    if (existingIndex >= 0) {
      const current = candles[existingIndex];
      current.high = Math.max(current.high, price);
      current.low = Math.min(current.low, price);
      current.close = price;
    } else candles.push(candle);
    candles.sort((left, right) => left.epoch - right.epoch);
    if (candles.length > 100) candles = candles.slice(-100);
    updateChartSummary();
    drawCandles();
  }

  function updateChartSummary() {
    const latest = candles[candles.length - 1];
    document.getElementById('workspace-chart-title').textContent = chartMarketLabel(chartSymbol.value);
    document.getElementById('workspace-chart-price').textContent = latest
      ? formatChartPrice(latest.close)
      : '—';
    document.getElementById('workspace-chart-time').textContent = Number.isFinite(lastChartTickEpoch)
      ? new Date(lastChartTickEpoch * 1000).toLocaleString()
      : 'Waiting for data';
    const values = latest ? {
      open: latest.open,
      high: latest.high,
      low: latest.low,
      close: latest.close,
      range: latest.high - latest.low
    } : null;
    const details = [
      ['open', 'candle-open'],
      ['high', 'candle-high'],
      ['low', 'candle-low'],
      ['close', 'candle-close'],
      ['range', 'candle-range']
    ];
    details.forEach(([key, id]) => {
      const element = document.getElementById(id);
      if (element) element.textContent = values ? formatChartPrice(values[key]) : '—';
    });
  }

  function drawCandles() {
    if (!chartCanvas) return;
    const context = chartCanvas.getContext('2d');
    if (!context) return;
    const rect = chartCanvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    chartCanvas.width = Math.max(1, Math.round(rect.width * ratio));
    chartCanvas.height = Math.max(1, Math.round(rect.height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const width = rect.width;
    const height = rect.height;
    const left = 68;
    const right = 12;
    const top = 14;
    const bottom = 22;
    const plotWidth = Math.max(1, width - left - right);
    const plotHeight = Math.max(1, height - top - bottom);
    context.clearRect(0, 0, width, height);
    const themeStyles = window.getComputedStyle(document.body);
    context.fillStyle = themeStyles.getPropertyValue('--chart-background').trim() || '#0d101a';
    context.fillRect(0, 0, width, height);
    context.font = '10px sans-serif';
    context.textAlign = 'right';
    context.textBaseline = 'middle';

    if (!candles.length) {
      context.fillStyle = themeStyles.getPropertyValue('--chart-label-color').trim() || '#888fa3';
      context.textAlign = 'center';
      context.fillText('Waiting for live Deriv candles…', width / 2, height / 2);
      return;
    }

    let min = Math.min(...candles.map((candle) => candle.low));
    let max = Math.max(...candles.map((candle) => candle.high));
    const padding = (max - min || Math.abs(max) * 0.0001 || 1) * 0.08;
    min -= padding;
    max += padding;
    const range = max - min || 1;
    const yFor = (price) => top + ((max - price) / range) * plotHeight;

    for (let row = 0; row <= 4; row += 1) {
      const y = top + (plotHeight / 4) * row;
      const price = max - (range / 4) * row;
      context.beginPath();
      context.strokeStyle = themeStyles.getPropertyValue('--chart-grid-color').trim() || '#242838';
      context.lineWidth = 1;
      context.moveTo(left, y);
      context.lineTo(width - right, y);
      context.stroke();
      context.fillStyle = themeStyles.getPropertyValue('--chart-label-color').trim() || '#8d93a7';
      context.fillText(formatChartPrice(price), left - 8, y);
    }

    const slotWidth = plotWidth / candles.length;
    const bodyWidth = Math.max(2, Math.min(10, slotWidth * 0.62));
    candles.forEach((candle, index) => {
      const centerX = left + slotWidth * (index + 0.5);
      const openY = yFor(candle.open);
      const closeY = yFor(candle.close);
      const up = candle.close >= candle.open;
      context.strokeStyle = up ? '#43d19e' : '#f0747e';
      context.fillStyle = up ? '#43d19e' : '#f0747e';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(centerX, yFor(candle.high));
      context.lineTo(centerX, yFor(candle.low));
      context.stroke();
      const bodyHeight = Math.max(1, Math.abs(closeY - openY));
      context.fillRect(centerX - bodyWidth / 2, Math.min(openY, closeY), bodyWidth, bodyHeight);
    });

    const movingAveragePeriod = Number(chartOverlay && chartOverlay.value);
    if (movingAveragePeriod > 0) {
      context.beginPath();
      let hasMovingAveragePoint = false;
      candles.forEach((candle, index) => {
        if (index < movingAveragePeriod - 1) return;
        const average = candles.slice(index - movingAveragePeriod + 1, index + 1)
          .reduce((sum, item) => sum + item.close, 0) / movingAveragePeriod;
        const x = left + slotWidth * (index + 0.5);
        const y = yFor(average);
        if (hasMovingAveragePoint) context.lineTo(x, y);
        else {
          context.moveTo(x, y);
          hasMovingAveragePoint = true;
        }
      });
      if (hasMovingAveragePoint) {
        context.strokeStyle = '#b89aff';
        context.lineWidth = 2;
        context.stroke();
      }
    }
  }

  function closeChartSocket() {
    window.clearTimeout(chartReconnectTimer);
    window.clearInterval(chartHeartbeatTimer);
    chartHeartbeatTimer = null;
    if (chartSocket && chartSocket.readyState < window.WebSocket.CLOSING) chartSocket.close();
    chartSocket = null;
  }

  function startChartFeed() {
    closeChartSocket();
    chartGeneration += 1;
    const generation = chartGeneration;
    candles = [];
    lastChartTickEpoch = null;
    updateChartSummary();
    drawCandles();
    if (!chartActive) return;

    chartShouldReconnect = true;
    setChartStatus('Connecting to Deriv…');
    try {
      chartSocket = new window.WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
    } catch (_error) {
      setChartStatus('Could not start the chart connection.', 'error');
      return;
    }

    const activeSocket = chartSocket;
    activeSocket.addEventListener('open', () => {
      if (generation !== chartGeneration) return;
      chartReconnectDelay = 1000;
      setChartStatus('Loading Deriv candle history and live ticks…');
      try {
        activeSocket.send(JSON.stringify({
          ticks_history: chartSymbol.value,
          end: 'latest',
          count: 100,
          style: 'candles',
          granularity: Number(chartInterval.value),
          req_id: 1
        }));
        activeSocket.send(JSON.stringify({
          ticks: chartSymbol.value,
          subscribe: 1,
          req_id: 2
        }));
        activeSocket.send(JSON.stringify({
          active_symbols: 'brief',
          req_id: 3
        }));
      } catch (error) {
        setChartStatus(`Could not request Deriv chart data: ${error.message}`, 'error');
        activeSocket.close();
        return;
      }
      chartHeartbeatTimer = window.setInterval(() => {
        if (generation === chartGeneration && activeSocket.readyState === window.WebSocket.OPEN) {
          try {
            activeSocket.send(JSON.stringify({ ping: 1, req_id: 100 }));
          } catch (error) {
            setChartStatus(`Deriv chart connection interrupted: ${error.message}`, 'error');
            activeSocket.close();
          }
        }
      }, 45_000);
    });
    activeSocket.addEventListener('message', (event) => {
      if (generation !== chartGeneration || activeSocket !== chartSocket) return;
      let response;
      try {
        response = JSON.parse(event.data);
      } catch (_error) {
        chartShouldReconnect = false;
        setChartStatus('Deriv returned an unreadable chart response.', 'error');
        closeChartSocket();
        return;
      }
      if (response.error) {
        if (response.echo_req && response.echo_req.active_symbols) {
          setChartMarketStatus(`Could not load Deriv markets: ${response.error.message || 'request rejected'} · using the listed synthetic indices`, 'error');
          return;
        }
        if (response.echo_req && response.echo_req.ticks_history) {
          setChartStatus(`Historical candles unavailable: ${response.error.message || 'request rejected'} · building candles from live ticks`, 'error');
          return;
        }
        chartShouldReconnect = false;
        setChartStatus(`Deriv chart error: ${response.error.message || 'request rejected'}`, 'error');
        activeSocket.close();
        return;
      }
      if (Array.isArray(response.active_symbols)) loadChartMarkets(response.active_symbols);
      if (Array.isArray(response.candles)) {
        loadChartHistory(response.candles, response.pip_size);
        setChartStatus('Deriv candle history loaded · waiting for live ticks', 'connected');
      }
      if (response.msg_type === 'tick' && response.tick) {
        addLiveChartTick(response.tick);
        setChartStatus('Live Deriv ticks connected · candles updating', 'connected');
      }
    });
    chartSocket.addEventListener('error', () => {
      if (generation === chartGeneration) setChartStatus('Chart connection interrupted; reconnecting…', 'error');
    });
    activeSocket.addEventListener('close', () => {
      if (generation !== chartGeneration || !chartActive || !chartShouldReconnect) return;
      setChartStatus('Chart feed unavailable; retrying…', 'error');
      chartReconnectTimer = window.setTimeout(() => {
        if (generation === chartGeneration && chartActive) startChartFeed();
      }, chartReconnectDelay);
      chartReconnectDelay = Math.min(chartReconnectDelay * 2, 30_000);
    });
  }

  if (analysisSymbol && analysisTickCount && analysisDigitGrid) {
    const overUnderPicker = document.getElementById('analysis-over-under-picker');
    const matchPicker = document.getElementById('analysis-match-picker');
    initializeAnalysisPicker(overUnderPicker, (digit) => {
      analysisOverUnderDigit = digit;
      updateAnalysisPicker(overUnderPicker, digit);
      renderAnalysis();
    });
    initializeAnalysisPicker(matchPicker, (digit) => {
      analysisMatchDigit = digit;
      updateAnalysisPicker(matchPicker, digit);
      renderAnalysis();
    });
    updateAnalysisPicker(overUnderPicker, analysisOverUnderDigit);
    updateAnalysisPicker(matchPicker, analysisMatchDigit);
    renderAnalysis();

    analysisSymbol.addEventListener('change', startAnalysisFeed);
    analysisTickCount.addEventListener('change', startAnalysisFeed);
    window.addEventListener('vision:sectionchange', (event) => {
      if (event.detail.section === 'analysis-tool') {
        analysisActive = true;
        analysisShouldReconnect = true;
        startAnalysisFeed();
      } else if (analysisActive) {
        analysisActive = false;
        analysisShouldReconnect = false;
        analysisGeneration += 1;
        closeAnalysisSocket();
        setAnalysisStatus('Tick feed is idle');
      }
    });
    window.addEventListener('pagehide', () => {
      analysisActive = false;
      analysisShouldReconnect = false;
      analysisGeneration += 1;
      closeAnalysisSocket();
    });
  }

  const riskForm = document.getElementById('risk-calculator-form');
  const riskCanvas = document.getElementById('risk-projection-chart');
  if (riskForm && riskCanvas) {
    function drawRiskProjection(values) {
      const context = riskCanvas.getContext('2d');
      if (!context) return;
      const rect = riskCanvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      riskCanvas.width = Math.max(1, Math.round(rect.width * ratio));
      riskCanvas.height = Math.max(1, Math.round(rect.height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, rect.width, rect.height);
      const styles = window.getComputedStyle(document.body);
      const left = 54;
      const right = 12;
      const top = 12;
      const bottom = 22;
      const width = Math.max(1, rect.width - left - right);
      const height = Math.max(1, rect.height - top - bottom);
      const minimum = Math.min(...values);
      const maximum = Math.max(...values);
      const spread = maximum - minimum || Math.abs(maximum) * 0.02 || 1;
      const low = minimum - spread * 0.08;
      const high = maximum + spread * 0.08;
      const yFor = (value) => top + ((high - value) / (high - low)) * height;

      context.font = '10px sans-serif';
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      for (let row = 0; row <= 3; row += 1) {
        const y = top + (height / 3) * row;
        const value = high - ((high - low) / 3) * row;
        context.beginPath();
        context.strokeStyle = styles.getPropertyValue('--chart-grid-color').trim() || '#283244';
        context.moveTo(left, y);
        context.lineTo(rect.width - right, y);
        context.stroke();
        context.fillStyle = styles.getPropertyValue('--chart-label-color').trim() || '#8b94a6';
        context.fillText(value.toLocaleString(undefined, { maximumFractionDigits: 0 }), left - 7, y);
      }
      context.beginPath();
      values.forEach((value, index) => {
        const x = left + (index / Math.max(1, values.length - 1)) * width;
        const y = yFor(value);
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.strokeStyle = values[values.length - 1] >= values[0] ? '#43d19e' : '#f0747e';
      context.lineWidth = 2;
      context.stroke();
    }

    function updateRiskScenario() {
      const startingBalance = Number(document.getElementById('risk-balance').value);
      const riskPercent = Number(document.getElementById('risk-percent').value);
      const winRate = Number(document.getElementById('risk-win-rate').value);
      const rewardRisk = Number(document.getElementById('risk-reward-ratio').value);
      const tradeCount = Number(document.getElementById('risk-trades').value);
      const inputs = [startingBalance, riskPercent, winRate, rewardRisk, tradeCount];
      const status = document.getElementById('risk-calculator-status');
      if (!inputs.every(Number.isFinite) || startingBalance <= 0 || startingBalance > 100000000
          || riskPercent <= 0 || riskPercent > 100 || winRate < 0 || winRate > 100
          || rewardRisk < 0 || rewardRisk > 20 || !Number.isInteger(tradeCount) || tradeCount < 1 || tradeCount > 200) {
        document.getElementById('risk-amount').textContent = '—';
        document.getElementById('risk-ending-balance').textContent = '—';
        document.getElementById('risk-change').textContent = '—';
        setFeedback(status, 'Enter values within the displayed input ranges.', 'error');
        return;
      }

      const riskFraction = riskPercent / 100;
      const winFraction = winRate / 100;
      const expectedTradeFactor = winFraction * (1 + riskFraction * rewardRisk) + (1 - winFraction) * (1 - riskFraction);
      const projection = [startingBalance];
      for (let trade = 1; trade <= tradeCount; trade += 1) {
        projection.push(projection[trade - 1] * expectedTradeFactor);
      }
      const endingBalance = projection[projection.length - 1];
      const change = endingBalance - startingBalance;
      const numberFormat = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
      document.getElementById('risk-amount').textContent = (startingBalance * riskFraction).toLocaleString(undefined, numberFormat);
      document.getElementById('risk-ending-balance').textContent = endingBalance.toLocaleString(undefined, numberFormat);
      document.getElementById('risk-change').textContent = `${change >= 0 ? '+' : '−'}${Math.abs(change).toLocaleString(undefined, numberFormat)}`;
      setFeedback(status, `Expected-value illustration across ${tradeCount} trades; not a forecast.`, '');
      drawRiskProjection(projection);
    }

    riskForm.addEventListener('input', updateRiskScenario);
    window.addEventListener('resize', updateRiskScenario);
    window.addEventListener('vision:themechange', updateRiskScenario);
    window.addEventListener('vision:sectionchange', (event) => {
      if (event.detail.section === 'risk-calculator') updateRiskScenario();
    });
    updateRiskScenario();
  }

  if (chartSymbol && chartInterval) {
    chartSymbol.addEventListener('change', startChartFeed);
    chartInterval.addEventListener('change', startChartFeed);
    if (chartOverlay) chartOverlay.addEventListener('change', drawCandles);
    window.addEventListener('resize', drawCandles);
    window.addEventListener('resize', drawManualMovement);
    window.addEventListener('vision:themechange', () => {
      drawManualMovement();
      drawCandles();
    });
    drawManualMovement();
    updateChartSummary();
    window.addEventListener('vision:sectionchange', (event) => {
      if (event.detail.section === 'manual-trader') {
        manualActive = true;
        manualShouldReconnect = true;
        if (manualSymbol.options[manualSymbol.selectedIndex]) {
          document.getElementById('manual-movement-symbol').textContent = manualSymbol.options[manualSymbol.selectedIndex].text;
        }
        loadAccount();
        startManualTickFeed();
      } else if (manualActive) {
        manualActive = false;
        manualShouldReconnect = false;
        manualGeneration += 1;
        closeManualTickSocket();
        setManualFeedStatus('Tick feed is idle');
      }
      if (event.detail.section === 'charts' && chartCanvas) {
        chartActive = true;
        startChartFeed();
      } else if (chartActive) {
        chartActive = false;
        chartGeneration += 1;
        closeChartSocket();
        setChartStatus('Chart feed is idle');
      }
    });
    window.addEventListener('pagehide', () => {
      manualActive = false;
      manualShouldReconnect = false;
      manualGeneration += 1;
      closeManualTickSocket();
      chartActive = false;
      chartShouldReconnect = false;
      chartGeneration += 1;
      closeChartSocket();
    });
  }
})();
