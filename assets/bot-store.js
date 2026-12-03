(() => {
  const panel = document.getElementById('panel-bot-store');
  const search = document.getElementById('bot-store-search');
  const status = document.getElementById('bot-store-status');
  const results = document.getElementById('bot-store-results');
  const filters = Array.from(panel.querySelectorAll('.bot-store-filter'));
  if (!panel || !search || !status || !results) return;

  let bots = null;
  let loading = null;
  let activeCategory = 'all';
  const savedKey = 'visionBotStoreFavorites';
  let savedBots = new Set();
  try {
    const storedFavorites = JSON.parse(localStorage.getItem(savedKey) || '[]');
    if (Array.isArray(storedFavorites)) savedBots = new Set(storedFavorites);
  } catch {
    localStorage.removeItem(savedKey);
  }

  function displayName(filename) {
    return filename.replace(/\.xml$/i, '').trim();
  }

  function isPremium(filename) {
    return /\b(premium|pro)\b/i.test(displayName(filename));
  }

  function isNoAnalysis(filename) {
    const name = displayName(filename).toLowerCase();
    return !/(analysis|rsi|stoch|trend|market monitor|premium|indicator|technical)/i.test(name);
  }

  function matchesCategory(filename) {
    if (activeCategory === 'my') return savedBots.has(filename);
    if (activeCategory === 'premium') return isPremium(filename);
    if (activeCategory === 'no-analysis') return isNoAnalysis(filename);
    return true;
  }

  function saveFavorites() {
    localStorage.setItem(savedKey, JSON.stringify(Array.from(savedBots)));
  }

  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const filtered = bots.filter((filename) => (
      matchesCategory(filename)
      && displayName(filename).toLocaleLowerCase().includes(query)
    ));
    const cards = document.createDocumentFragment();

    filtered.forEach((filename) => {
      const card = document.createElement('article');
      card.className = 'tool-card bot-store-item';
      card.tabIndex = 0;
      card.setAttribute('role', 'group');
      card.setAttribute('aria-label', `${displayName(filename)} bot`);

      const title = document.createElement('h2');
      title.textContent = displayName(filename);

      const actions = document.createElement('div');
      actions.className = 'bot-store-actions';

      const saveButton = document.createElement('button');
      saveButton.type = 'button';
      saveButton.className = 'bot-store-save';
      saveButton.setAttribute('aria-pressed', String(savedBots.has(filename)));
      saveButton.textContent = savedBots.has(filename) ? '★ Saved' : '☆ Save';
      saveButton.addEventListener('click', () => {
        if (savedBots.has(filename)) {
          savedBots.delete(filename);
        } else {
          savedBots.add(filename);
        }
        saveFavorites();
        render();
      });

      const link = document.createElement('a');
      link.className = 'tool-secondary-link bot-store-download';
      link.href = `/assets/bots/free-dbots/${encodeURIComponent(filename)}`;
      link.download = filename;
      link.textContent = 'Download XML';

      const loadButton = document.createElement('button');
      loadButton.type = 'button';
      loadButton.className = 'tool-secondary-link bot-store-download bot-store-load';
      loadButton.textContent = 'Load in Bot Builder';
      loadButton.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('vision:load-bot', { detail: { filename } }));
      });

      card.addEventListener('click', (event) => {
        if (event.target === saveButton || saveButton.contains(event.target)) return;
        if (event.target === link || link.contains(event.target)) return;
        if (event.target === loadButton || loadButton.contains(event.target)) return;
        link.click();
      });
      card.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        link.click();
      });

      actions.append(saveButton, link, loadButton);
      card.append(title, actions);
      cards.append(card);
    });

    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'bot-store-empty';
      empty.textContent = 'No bots match that search.';
      cards.append(empty);
    }

    results.replaceChildren(cards);
    status.textContent = `Showing ${filtered.length} of ${bots.length} bots.`;
  }

  async function load() {
    if (bots) return render();
    if (loading) return loading;

    loading = (async () => {
      try {
        const response = await fetch('/api/bot-store', { credentials: 'same-origin' });
        if (!response.ok) throw new Error(`Request failed (${response.status}).`);
        const data = await response.json();
        if (!Array.isArray(data.bots) || data.bots.some((filename) => (
          typeof filename !== 'string' || !/\.xml$/i.test(filename) || /[\\/]/.test(filename)
        ))) {
          throw new Error('The bot collection has an invalid format.');
        }
        bots = data.bots;
        search.disabled = false;
        render();
      } catch (error) {
        results.replaceChildren();
        status.textContent = `Unable to load the bot collection: ${error.message}`;
      } finally {
        loading = null;
      }
    })();

    return loading;
  }

  search.addEventListener('input', () => {
    if (bots) render();
  });
  search.addEventListener('change', () => {
    if (bots) render();
  });
  search.closest('.bot-store-search')?.addEventListener('click', () => {
    search.focus();
  });
  filters.forEach((filter) => {
    filter.addEventListener('click', () => {
      activeCategory = filter.dataset.category;
      filters.forEach((item) => {
        const selected = item === filter;
        item.classList.toggle('active', selected);
        item.setAttribute('aria-selected', String(selected));
      });
      if (bots) render();
    });
  });
  window.addEventListener('vision:sectionchange', (event) => {
    if (event.detail?.section === 'bot-store') load();
  });
  load();
})();
