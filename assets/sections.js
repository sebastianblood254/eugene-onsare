(() => {
  const tabs = Array.from(document.querySelectorAll('[data-section]'));
  const workspaceLogin = document.getElementById('workspace-login');
  const workspaceTokenLogin = document.getElementById('workspace-token-login');
  const workspaceSignup = document.getElementById('workspace-signup');
  const workspaceLogout = document.getElementById('workspace-logout');
  const workspaceAuthStatus = document.getElementById('workspace-auth-status');
  const workspaceAccountNav = document.querySelector('.workspace-account-nav');
  const workspaceDerivAccount = document.getElementById('workspace-deriv-account');
  const workspaceAccountSelect = document.getElementById('workspace-account-switcher');
  const workspaceAccountType = document.getElementById('workspace-account-type');
  const workspaceAccountBalance = document.getElementById('workspace-account-balance');
  const workspaceAccountChevron = document.getElementById('workspace-account-chevron');
  const workspaceAccountList = document.getElementById('workspace-account-list');
  const workspaceTransfer = document.getElementById('workspace-transfer');
  const botBuilderFrame = document.getElementById('bot-builder-frame');
  const builderAppPanel = document.getElementById('panel-builder-app');
  const apiTokenDialog = document.getElementById('api-token-dialog');
  const apiTokenForm = document.getElementById('api-token-form');
  const apiTokenInput = document.getElementById('api-token-value');
  const apiTokenSubmit = document.getElementById('api-token-submit');
  const apiTokenStatus = document.getElementById('api-token-status');
  const themeToggle = document.getElementById('theme-toggle');
  const menuButton = document.getElementById('workspace-menu-button');
  const sidebar = document.getElementById('workspace-sidebar');
  const sidebarBackdrop = document.getElementById('workspace-sidebar-backdrop');
  const sidebarClose = document.getElementById('workspace-sidebar-close');
  const builderViews = {
    dashboard: 'dashboard',
    'bot-builder': 'bot_builder',
    charts: 'chart'
  };
  let selectedBuilderView = 'dashboard';
  let selectedBuilderSection = 'dashboard';
  let pendingBotImport = null;
  let connected = false;
  let builderAccountState = null;
  let lastNotifiedAuthState = null;
  const notifyBotBuilderAuthChange = (isConnected) => {
    if (
      !botBuilderFrame ||
      !botBuilderFrame.dataset.loaded ||
      botBuilderFrame.dataset.ready !== 'true' ||
      !botBuilderFrame.contentWindow
    ) return;
    if (lastNotifiedAuthState === isConnected) return;
    if (lastNotifiedAuthState === null && !isConnected) {
      lastNotifiedAuthState = false;
      return;
    }
    botBuilderFrame.contentWindow.postMessage(
      { type: 'VISION_AUTH_CHANGED', connected: isConnected },
      window.location.origin
    );
    lastNotifiedAuthState = isConnected;
  };
  function closeAccountMenu() {
    workspaceAccountList.hidden = true;
    workspaceAccountSelect.setAttribute('aria-expanded', 'false');
  }

  function postBuilderAccountAction(message) {
    if (!botBuilderFrame?.contentWindow || botBuilderFrame.dataset.ready !== 'true') return false;
    botBuilderFrame.contentWindow.postMessage(message, window.location.origin);
    return true;
  }

  function renderWorkspaceAccount() {
    const activeAccount = builderAccountState?.activeAccount;
    const visible = connected && Boolean(activeAccount);
    workspaceDerivAccount.hidden = !visible;
    workspaceTransfer.hidden = !visible || !activeAccount?.currency;
    if (!visible) {
      closeAccountMenu();
      workspaceAccountList.replaceChildren();
      delete workspaceAccountList.dataset.accountsKey;
      return;
    }

    workspaceAccountType.textContent = activeAccount.isVirtual ? 'Demo account' : 'Real account';
    workspaceAccountBalance.textContent = activeAccount.currency
      ? `${activeAccount.balance} ${activeAccount.currency}`
      : 'No currency assigned';

    const accounts = builderAccountState.accounts;
    const canSwitch = builderAccountState.canSwitch && accounts.length > 1;
    const menuOpen = !workspaceAccountList.hidden && canSwitch;
    workspaceAccountSelect.disabled = !canSwitch;
    workspaceAccountChevron.hidden = !canSwitch;

    if (workspaceAccountList.dataset.accountsKey !== builderAccountState.accountsKey) {
      workspaceAccountList.replaceChildren();
      accounts.forEach((account) => {
        const option = document.createElement('button');
        option.className = 'workspace-account-option';
        option.type = 'button';
        option.setAttribute('role', 'option');
        option.dataset.loginid = account.loginid;

        const type = document.createElement('span');
        type.className = 'workspace-account-option-type';
        type.textContent = account.isVirtual ? 'Demo account' : 'Real account';
        const balance = document.createElement('strong');
        balance.className = 'workspace-account-option-balance';
        balance.textContent = account.currency ? `${account.balance} ${account.currency}` : 'No currency assigned';
        option.append(type, balance);
        workspaceAccountList.append(option);
      });
      workspaceAccountList.dataset.accountsKey = builderAccountState.accountsKey;
    }

    workspaceAccountList.querySelectorAll('[data-loginid]').forEach((option) => {
      option.setAttribute('aria-selected', String(option.dataset.loginid === activeAccount.loginid));
    });
    workspaceAccountList.hidden = !menuOpen;
    workspaceAccountSelect.setAttribute('aria-expanded', String(menuOpen));
  }

  function updateWorkspaceAccount(message) {
    const isAccount = (account) => account && typeof account === 'object'
      && typeof account.loginid === 'string'
      && typeof account.currency === 'string'
      && typeof account.balance === 'string'
      && typeof account.isVirtual === 'boolean';
    const accounts = Array.isArray(message.accounts) ? message.accounts.filter(isAccount) : [];
    const activeAccount = isAccount(message.activeAccount) ? message.activeAccount : null;
    if (activeAccount && !accounts.some((account) => account.loginid === activeAccount.loginid)) {
      accounts.push(activeAccount);
    }
    builderAccountState = activeAccount
      ? {
          activeAccount,
          accounts,
          accountsKey: JSON.stringify(accounts),
          canSwitch: message.canSwitch === true
        }
      : null;
    renderWorkspaceAccount();
  }

  const openTokenLogin = new URLSearchParams(window.location.search).get('openTokenLogin');
  if (openTokenLogin === '1') {
    window.history.replaceState({}, '', window.location.pathname);
    apiTokenDialog.showModal();
  }

  const riskDisclaimerOpen = document.getElementById('risk-disclaimer-open');
  const riskDisclaimerDialog = document.getElementById('risk-disclaimer-dialog');
  const riskDisclaimerClose = document.getElementById('risk-disclaimer-close');
  if (riskDisclaimerOpen && riskDisclaimerDialog && riskDisclaimerClose) {
    riskDisclaimerOpen.addEventListener('click', () => riskDisclaimerDialog.showModal());
    riskDisclaimerClose.addEventListener('click', () => riskDisclaimerDialog.close());
    riskDisclaimerDialog.addEventListener('click', (event) => {
      if (event.target === riskDisclaimerDialog) riskDisclaimerDialog.close();
    });
  }

  function renderWorkspaceAuth() {
    const signedIn = connected;
    workspaceAccountNav.hidden = signedIn;
    workspaceLogin.hidden = signedIn;
    workspaceTokenLogin.hidden = signedIn;
    workspaceSignup.hidden = signedIn;
    workspaceLogout.hidden = !signedIn;
    renderWorkspaceAccount();
  }

  function showBuilderView(section) {
    const view = builderViews[section];
    if (!view || !builderAppPanel || !botBuilderFrame) return false;

    selectedBuilderView = view;
    selectedBuilderSection = section;
    builderAppPanel.hidden = false;
    builderAppPanel.setAttribute('aria-labelledby', `tab-${section}`);
    const frameShell = botBuilderFrame?.closest('.bot-builder-frame-shell');
    if (frameShell) frameShell.hidden = false;

    if (!botBuilderFrame.dataset.loaded) {
      botBuilderFrame.dataset.loaded = 'true';
      botBuilderFrame.src = `/bot-builder/?embedded=1#${view}`;
    } else if (botBuilderFrame.dataset.ready === 'true' && botBuilderFrame.contentWindow) {
      botBuilderFrame.contentWindow.postMessage(
        { type: 'VISION_NAVIGATE_TAB', tab: view, chartsOnly: section === 'charts' },
        window.location.origin
      );
    }

    return true;
  }

  function sendPendingBotImport() {
    if (!pendingBotImport || botBuilderFrame.dataset.ready !== 'true' || !botBuilderFrame.contentWindow) return;
    botBuilderFrame.contentWindow.postMessage(
      { type: 'VISION_LOAD_BOT_XML', ...pendingBotImport },
      window.location.origin
    );
    pendingBotImport = null;
  }

  function setSidebarOpen(open) {
    if (!sidebar || !sidebarBackdrop || !menuButton) return;
    sidebar.classList.toggle('open', open);
    sidebar.setAttribute('aria-hidden', String(!open));
    menuButton.setAttribute('aria-expanded', String(open));
    sidebarBackdrop.hidden = !open;
  }

  menuButton?.addEventListener('click', () => setSidebarOpen(!sidebar.classList.contains('open')));
  sidebarClose?.addEventListener('click', () => setSidebarOpen(false));
  sidebarBackdrop?.addEventListener('click', () => setSidebarOpen(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setSidebarOpen(false);
  });
  workspaceAccountSelect.addEventListener('click', () => {
    if (workspaceAccountSelect.disabled) return;
    const open = workspaceAccountList.hidden;
    workspaceAccountList.hidden = !open;
    workspaceAccountSelect.setAttribute('aria-expanded', String(open));
  });
  workspaceAccountList.addEventListener('click', (event) => {
    const option = event.target instanceof Element ? event.target.closest('[data-loginid]') : null;
    if (!option || option.getAttribute('aria-selected') === 'true') return;
    if (!postBuilderAccountAction({ type: 'VISION_SELECT_ACCOUNT', loginid: option.dataset.loginid })) {
      workspaceAuthStatus.hidden = false;
      workspaceAuthStatus.textContent = 'The Deriv account selector is still loading. Try again shortly.';
      workspaceAuthStatus.dataset.state = 'error';
      return;
    }
    closeAccountMenu();
  });
  document.addEventListener('click', (event) => {
    if (!workspaceDerivAccount.contains(event.target)) closeAccountMenu();
  });
  workspaceTransfer.addEventListener('click', () => {
    if (postBuilderAccountAction({ type: 'VISION_TRANSFER' })) return;
    workspaceAuthStatus.hidden = false;
    workspaceAuthStatus.textContent = 'The Deriv transfer page is still loading. Try again shortly.';
    workspaceAuthStatus.dataset.state = 'error';
  });

  function closeApiTokenDialog() {
    apiTokenInput.value = '';
    apiTokenStatus.hidden = true;
    apiTokenStatus.textContent = '';
    delete apiTokenStatus.dataset.state;
    apiTokenDialog.close();
  }

  workspaceTokenLogin.addEventListener('click', () => apiTokenDialog.showModal());
  document.getElementById('api-token-close').addEventListener('click', closeApiTokenDialog);
  document.getElementById('api-token-cancel').addEventListener('click', closeApiTokenDialog);
  apiTokenDialog.addEventListener('close', () => {
    apiTokenInput.value = '';
  });
  apiTokenForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const token = apiTokenInput.value.trim();
    apiTokenInput.value = '';
    apiTokenStatus.hidden = false;
    delete apiTokenStatus.dataset.state;
    apiTokenStatus.textContent = 'Validating the token with Deriv…';
    apiTokenSubmit.disabled = true;
    try {
      const response = await fetch('/api/deriv/token/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Token login failed (${response.status}).`);
      connected = true;
      renderWorkspaceAuth();
      notifyBotBuilderAuthChange(true);
      workspaceAuthStatus.hidden = false;
      workspaceAuthStatus.textContent = 'Connected to Deriv with an API token. Demo trading only.';
      workspaceAuthStatus.dataset.state = 'success';
      closeApiTokenDialog();
    } catch (error) {
      apiTokenStatus.hidden = false;
      apiTokenStatus.textContent = error.message;
      apiTokenStatus.dataset.state = 'error';
    } finally {
      apiTokenInput.value = '';
      apiTokenSubmit.disabled = false;
    }
  });

  function setTheme(theme, persist = true) {
    document.body.dataset.theme = theme;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    if (persist) {
      localStorage.setItem('visionTheme', theme);
      localStorage.setItem('theme', theme);
    }
    themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
    themeToggle.setAttribute('aria-label', `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`);
    themeToggle.innerHTML = theme === 'light' ? '☾ Night mode' : '☀ Light mode';
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'light' ? '#f5f7fb' : '#080b14';
    window.dispatchEvent(new CustomEvent('vision:themechange', { detail: { theme } }));
  }

  const savedTheme = localStorage.getItem('visionTheme') || localStorage.getItem('theme');
  setTheme(savedTheme === 'light' ? 'light' : 'dark');
  window.addEventListener('storage', event => {
    if (!['theme', 'visionTheme'].includes(event.key) || !['light', 'dark'].includes(event.newValue)) return;
    if (event.key === 'theme') localStorage.setItem('visionTheme', event.newValue);
    if (event.key === 'visionTheme') localStorage.setItem('theme', event.newValue);
    setTheme(event.newValue, false);
  });
  themeToggle.addEventListener('click', () => {
    const theme = document.body.dataset.theme === 'light' ? 'dark' : 'light';
    setTheme(theme);
  });
  renderWorkspaceAuth();

  workspaceLogout.addEventListener('click', async () => {
    workspaceLogout.disabled = true;
    localStorage.removeItem('visionLoggedIn');
    localStorage.removeItem('visionUserEmail');
    renderWorkspaceAuth();
    workspaceAuthStatus.hidden = false;
    workspaceAuthStatus.textContent = 'Signing out…';
    workspaceAuthStatus.dataset.state = 'info';
    try {
      const response = await fetch('/api/deriv/logout', {
        method: 'POST',
        credentials: 'same-origin'
      });
      if (!response.ok) throw new Error(`Deriv sign-out failed (${response.status}).`);
      connected = false;
      builderAccountState = null;
      renderWorkspaceAuth();
      notifyBotBuilderAuthChange(false);
      workspaceAuthStatus.textContent = 'Signed out of VISION and Deriv.';
      workspaceAuthStatus.dataset.state = 'info';
    } catch (error) {
      workspaceAuthStatus.textContent = `Signed out of VISION, but Deriv sign-out failed: ${error.message}`;
      workspaceAuthStatus.dataset.state = 'error';
    } finally {
      workspaceLogout.disabled = false;
      renderWorkspaceAuth();
    }
  });

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      const builderViewSelected = showBuilderView(tab.dataset.section);

      tabs.forEach((item) => {
        const selected = item === tab;
        item.classList.toggle('active', selected);
        item.setAttribute('aria-selected', String(selected));
        if (!builderViews[item.dataset.section]) {
          const panel = document.getElementById(item.getAttribute('aria-controls'));
          if (panel) panel.hidden = !selected;
        }
      });
      if (!builderViewSelected && builderAppPanel) builderAppPanel.hidden = true;
      window.dispatchEvent(new CustomEvent('vision:sectionchange', { detail: { section: tab.dataset.section } }));
    });

    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const nextIndex = (index + direction + tabs.length) % tabs.length;
      tabs[nextIndex].focus();
      tabs[nextIndex].click();
    });
  });

  const initialTab = tabs.find((tab) => tab.classList.contains('active'));
  if (initialTab) showBuilderView(initialTab.dataset.section);

  document.querySelectorAll('[data-open-section]').forEach((shortcut) => {
    shortcut.addEventListener('click', () => {
      const target = tabs.find((tab) => tab.dataset.section === shortcut.dataset.openSection);
      if (target) target.click();
    });
  });
  document.querySelectorAll('[data-open-token-dialog]').forEach((shortcut) => {
    shortcut.addEventListener('click', () => apiTokenDialog.showModal());
  });

  window.addEventListener('vision:load-bot', async (event) => {
    const filename = event.detail?.filename;
    const builderTab = tabs.find((tab) => tab.dataset.section === 'bot-builder');
    if (
      typeof filename !== 'string' ||
      !/\.xml$/i.test(filename) ||
      /[\\/]/.test(filename) ||
      !builderTab
    ) return;

    if (!window.confirm(
      `Load "${filename}" into Bot Builder? This replaces the current workspace, but will not start the bot.`
    )) return;

    try {
      const response = await fetch(`/assets/bots/free-dbots/${encodeURIComponent(filename)}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!response.ok) throw new Error(`Request failed (${response.status}).`);
      const xml = await response.text();
      if (xml.length > 500_000) throw new Error('The bot file is too large to load.');
      const documentXml = new DOMParser().parseFromString(xml, 'application/xml');
      if (
        documentXml.querySelector('parsererror') ||
        documentXml.documentElement?.localName !== 'xml' ||
        documentXml.documentElement.getAttribute('is_dbot') !== 'true'
      ) {
        throw new Error('The selected file is not a valid Deriv Bot XML strategy.');
      }

      pendingBotImport = { filename, xml };
      builderTab.click();
      sendPendingBotImport();
    } catch (error) {
      window.alert(`Unable to load "${filename}": ${error.message}`);
    }
  });

  async function loadConnection() {
    try {
      const response = await fetch('/api/deriv/status', { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Deriv status request failed (${response.status}).`);
      const result = await response.json();
      connected = result.connected;
      if (!connected) builderAccountState = null;
      renderWorkspaceAuth();
      notifyBotBuilderAuthChange(connected);
    } catch (error) {
      workspaceAuthStatus.hidden = false;
      workspaceAuthStatus.textContent = `Unable to check Deriv connection: ${error.message}`;
      workspaceAuthStatus.dataset.state = 'error';
    }
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.source !== botBuilderFrame?.contentWindow) return;
    const message = event.data;
    if (!message || typeof message !== 'object') return;

    if (message.type === 'VISION_BOT_BUILDER_READY') {
      botBuilderFrame.dataset.ready = 'true';
      botBuilderFrame.contentWindow.postMessage(
        {
          type: 'VISION_NAVIGATE_TAB',
          tab: selectedBuilderView,
          chartsOnly: selectedBuilderSection === 'charts'
        },
        window.location.origin
      );
      sendPendingBotImport();
      notifyBotBuilderAuthChange(connected);
    } else if (message.type === 'VISION_NAVIGATE_HOME') {
      tabs.find((tab) => tab.dataset.section === 'dashboard')?.click();
    } else if (message.type === 'VISION_AUTH_REQUEST') {
      const destination = message.path === '/signup.html'
        ? '/signup.html'
        : message.path === '/login.html'
          ? '/login.html'
          : null;
      if (destination) window.location.assign(destination);
    } else if (message.type === 'VISION_AUTH_CHANGED') {
      loadConnection();
    } else if (message.type === 'VISION_AUTH_ERROR') {
      workspaceAuthStatus.hidden = false;
      workspaceAuthStatus.textContent =
        'Deriv authorization needs attention. Your workspace and transaction history are kept; log out and sign in again to restore account access.';
      workspaceAuthStatus.dataset.state = 'error';
    } else if (message.type === 'VISION_ACCOUNT_STATE') {
      updateWorkspaceAccount(message);
    } else if (message.type === 'VISION_BOT_LOAD_RESULT') {
      if (message.ok === true) {
        window.alert(`"${message.filename}" is loaded in Bot Builder. Review the blocks before pressing Run.`);
      } else {
        window.alert(`Unable to load "${message.filename}": ${message.error || 'Unknown error.'}`);
      }
    }
  });

  const callbackStatus = new URLSearchParams(window.location.search).get('deriv');
  if (callbackStatus) {
    window.history.replaceState({}, '', window.location.pathname);
  }
  const callbackMessages = {
    'setup-required': 'Deriv sign-in is unavailable until OAuth is configured on the server.',
    cancelled: 'Authorization was cancelled on Deriv. You can try again when ready.',
    error: 'Deriv sign-in did not finish. Check that your Deriv app callback URL exactly matches DERIV_REDIRECT_URI, then try again.'
  };
  if (callbackMessages[callbackStatus]) {
    workspaceAuthStatus.hidden = false;
    workspaceAuthStatus.textContent = callbackMessages[callbackStatus];
    workspaceAuthStatus.dataset.state = callbackStatus === 'cancelled' ? 'info' : 'error';
  }
  loadConnection().then(() => {
    if (callbackStatus === 'connected' && connected) {
      workspaceAuthStatus.hidden = false;
      workspaceAuthStatus.textContent = "Welcome back. You're signed in to Deriv and back in your VISION workspace.";
      workspaceAuthStatus.dataset.state = 'success';
    } else if (callbackStatus === 'connected' && !connected) {
      workspaceAuthStatus.hidden = false;
      workspaceAuthStatus.textContent = 'Deriv session could not be restored. Please authorize again.';
      workspaceAuthStatus.dataset.state = 'error';
    }
  });
})();
