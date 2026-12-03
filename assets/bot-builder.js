(() => {
  const botNameElement = document.getElementById('selected-bot-name');
  const statusElement = document.getElementById('bot-builder-status');
  const loadingElement = document.getElementById('bot-editor-loading');
  const workspaceFrame = document.getElementById('bot-workspace-frame');
  const workspaceElement = document.getElementById('bot-blockly-workspace');
  const createFlow = document.getElementById('bot-create-flow');
  const createForm = document.getElementById('bot-create-form');
  const marketSelect = document.getElementById('bot-create-market');
  const downloadButton = document.getElementById('bot-download-edited');
  const reloadButton = document.getElementById('bot-reload');
  const runButton = document.getElementById('bot-run');
  const stopButton = document.getElementById('bot-stop');
  const runConfirmation = document.getElementById('bot-run-confirmation');
  const accountStatusElement = document.getElementById('bot-account-status');
  const runStateElement = document.getElementById('bot-run-state');
  const runIndicator = document.getElementById('bot-run-indicator');
  const toolboxToggleButton = document.getElementById('bot-toolbox-toggle');
  const guideDialog = document.getElementById('bot-guide-dialog');
  const guideOpenButton = document.getElementById('bot-guide-open');
  const guideCloseButton = document.getElementById('bot-guide-close');
  const guideSkipButton = document.getElementById('bot-guide-skip');
  const guideBackButton = document.getElementById('bot-guide-back');
  const guideNextButton = document.getElementById('bot-guide-next');
  const guideProgress = document.getElementById('bot-guide-progress');
  const guideStepTitle = document.getElementById('bot-guide-step-title');
  const guideCopy = document.getElementById('bot-guide-copy');
  const undoButton = document.getElementById('bot-undo');
  const redoButton = document.getElementById('bot-redo');
  const centerWorkspaceButton = document.getElementById('bot-center-workspace');
  const zoomInButton = document.getElementById('bot-zoom-in');
  const zoomOutButton = document.getElementById('bot-zoom-out');
  const publicFeedUrl = 'wss://api.derivws.com/trading/v1/options/ws/public';
  const botStakeLimit = 50;
  const blockLibraryUrl = 'assets/bots/one-percent-trading-bot.xml';
  const guideSeenKey = 'visionBotBuilderScratchGuideSeen';
  const guideSteps = [
    {
      title: 'Set up your bot',
      copy: 'Choose an active synthetic market, contract duration, starting stake, and loss limits. This flow creates a new bot without loading a strategy template.'
    },
    {
      title: 'Build and review rules',
      copy: 'Start with the previous-candle Rise/Fall rule. Review the generated Deriv blocks, then use the toolbox to edit supported conditions and trade settings.'
    },
    {
      title: 'Run on demo',
      copy: 'Connect a Deriv demo Options account, confirm the risk, and select Run. The runner validates supported blocks, caps each stake at 50 account-currency units, and stops at your loss limit. Live-money execution is disabled.'
    }
  ];
  const botAllowedSymbols = new Set([
    'R_10', 'R_25', 'R_50', 'R_75', 'R_100',
    '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V',
    'stpRNG4'
  ]);
  const runnableBlockTypes = new Set([
    'trade_definition',
    'trade_definition_market',
    'trade_definition_tradetype',
    'trade_definition_contracttype',
    'trade_definition_candleinterval',
    'trade_definition_restartbuysell',
    'trade_definition_restartonerror',
    'trade_definition_tradeoptions',
    'before_purchase',
    'purchase',
    'read_ohlc',
    'controls_if',
    'logic_compare',
    'variables_get',
    'variables_set',
    'math_number',
    'text'
  ]);
  const fallbackBotMarkets = [{
    market: 'synthetic_index',
    submarket: 'step_index',
    symbol: 'stpRNG4',
    displayName: 'Step Index'
  }];
  let botMarketRecords = fallbackBotMarkets;
  let botMarketsLoaded = false;
  let botMarketLoadPromise;
  let botMarketLoadError = '';
  let currentBotName = 'New bot';
  let currentBotFilename = 'my-deriv-bot';
  let workspace;
  let loadGeneration = 0;
  let blockLibraryXmlDocument;
  let isLoading = false;
  let needsReload = true;
  let botRunnerAvailable = false;
  let botSocket;
  let botHeartbeat;
  let botRunGeneration = 0;
  let isBotStarting = false;
  let isBotRunning = false;
  let isBotTrading = false;
  let botHistoryLoaded = false;
  let currentBotCandle;
  let botStrategy;
  let toolboxSearchTerm = '';
  let toolboxVisible = true;
  let botCurrentStake = 0;
  let botTotalProfit = 0;
  let botPauseUntil = 0;
  let activeGuideStep = 0;
  botNameElement.textContent = currentBotName;

  function renderGuideStep() {
    const step = guideSteps[activeGuideStep];
    guideProgress.textContent = `Step ${activeGuideStep + 1} of ${guideSteps.length}`;
    guideStepTitle.textContent = step.title;
    guideCopy.textContent = step.copy;
    guideBackButton.hidden = activeGuideStep === 0;
    guideNextButton.textContent = activeGuideStep === 0
      ? 'Start'
      : activeGuideStep === guideSteps.length - 1 ? 'Finish' : 'Next';
  }

  function openGuide() {
    activeGuideStep = 0;
    renderGuideStep();
    if (!guideDialog.open) guideDialog.showModal();
  }

  function closeGuide() {
    if (guideDialog.open) guideDialog.close();
  }

  guideOpenButton.addEventListener('click', openGuide);
  guideCloseButton.addEventListener('click', closeGuide);
  guideSkipButton.addEventListener('click', closeGuide);
  guideBackButton.addEventListener('click', () => {
    activeGuideStep = Math.max(0, activeGuideStep - 1);
    renderGuideStep();
  });
  guideNextButton.addEventListener('click', () => {
    if (activeGuideStep === guideSteps.length - 1) {
      closeGuide();
      return;
    }
    activeGuideStep += 1;
    renderGuideStep();
  });
  guideDialog.addEventListener('close', () => {
    try {
      window.localStorage.setItem(guideSeenKey, 'true');
    } catch (error) {
      setStatus(`The guide was closed, but this browser could not save that preference: ${error.message}`, 'error');
    }
  });

  function setStatus(message, state) {
    statusElement.textContent = message;
    if (state) statusElement.dataset.state = state;
    else delete statusElement.dataset.state;
  }

  function blockField(fieldElement) {
    const name = fieldElement.getAttribute('name');
    const value = fieldElement.textContent || '';
    const id = fieldElement.getAttribute('id');
    return {
      name,
      field: id
        ? new Blockly.FieldVariable(value || 'item')
        : getBotDropdownChoices(name)
          ? new Blockly.FieldDropdown(() => {
            const choices = getBotDropdownChoices(name);
            if (!choices.some((choice) => choice[1] === value)) {
              choices.unshift([`Current value (${value})`, value]);
            }
            return choices;
          })
          : new Blockly.FieldTextInput(value)
    };
  }

  function displayMarketValue(value) {
    return String(value || '')
      .split(/[_-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  function getBotDropdownChoices(name) {
    const marketChoices = (key) => Array.from(new Map(
      botMarketRecords.map((record) => [record[key], displayMarketValue(record[key])])
    ), ([value, label]) => [label, value]);
    const choicesByField = {
      MARKET_LIST: marketChoices('market'),
      SUBMARKET_LIST: marketChoices('submarket'),
      SYMBOL_LIST: botMarketRecords.map((record) => [
        `${record.displayName} (${record.symbol})`,
        record.symbol
      ]),
      TRADETYPECAT_LIST: [['Rise/Fall', 'callput']],
      TRADETYPE_LIST: [['Rise/Fall', 'callput']],
      TYPE_LIST: [['Both Rise and Fall', 'both'], ['Rise only', 'call'], ['Fall only', 'put']],
      CANDLEINTERVAL_LIST: [
        ['1 second', '1'], ['5 seconds', '5'], ['10 seconds', '10'], ['15 seconds', '15'],
        ['30 seconds', '30'], ['1 minute', '60'], ['2 minutes', '120'], ['3 minutes', '180'],
        ['5 minutes', '300'], ['10 minutes', '600'], ['15 minutes', '900'], ['30 minutes', '1800'],
        ['1 hour', '3600'], ['4 hours', '14400'], ['1 day', '86400']
      ],
      DURATIONTYPE_LIST: [
        ['Ticks', 't'], ['Seconds', 's'], ['Minutes', 'm'], ['Hours', 'h'], ['Days', 'd']
      ],
      PURCHASE_LIST: [['Rise (CALL)', 'CALL'], ['Fall (PUT)', 'PUT']],
      OHLCFIELD_LIST: [['Open', 'open'], ['High', 'high'], ['Low', 'low'], ['Close', 'close']],
      OP: [['=', 'EQ'], ['≠', 'NEQ'], ['<', 'LT'], ['≤', 'LTE'], ['>', 'GT'], ['≥', 'GTE']],
      CHECK_RESULT: [['Win', 'win'], ['Loss', 'loss']],
      RESTARTONERROR: [['Yes', 'TRUE'], ['No', 'FALSE']],
      TIME_MACHINE_ENABLED: [['Yes', 'TRUE'], ['No', 'FALSE']],
      CHECK_DIRECTION: [['Rise', 'rise'], ['Fall', 'fall']],
      NOTIFICATION_TYPE: [['Info', 'info'], ['Success', 'success'], ['Warning', 'warning'], ['Error', 'error']],
      NOTIFICATION_SOUND: [['Silent', 'silent'], ['Alert', 'alert']]
    };
    const choices = choicesByField[name];
    return choices && choices.length ? choices.map((choice) => [...choice]) : null;
  }

  function loadBotMarkets() {
    if (botMarketsLoaded) return Promise.resolve('');
    if (botMarketLoadPromise) return botMarketLoadPromise;

    botMarketLoadPromise = new Promise((resolve, reject) => {
      let socket;
      let settled = false;
      const timeout = window.setTimeout(() => finish(new Error('Deriv market list request timed out.')), 10_000);

      function finish(error, records) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (socket && socket.readyState < window.WebSocket.CLOSING) socket.close();
        if (error) reject(error);
        else resolve(records);
      }

      try {
        socket = new window.WebSocket(publicFeedUrl);
      } catch (error) {
        finish(error);
        return;
      }
      socket.addEventListener('open', () => {
        try {
          socket.send(JSON.stringify({ active_symbols: 'brief', req_id: 21 }));
        } catch (error) {
          finish(error);
        }
      });
      socket.addEventListener('message', (event) => {
        let response;
        try {
          response = JSON.parse(event.data);
        } catch (_error) {
          finish(new Error('Deriv returned unreadable market data.'));
          return;
        }
        if (response.req_id !== 21) return;
        if (response.error) {
          finish(new Error(response.error.message || 'Deriv rejected the market list request.'));
          return;
        }
        if (!Array.isArray(response.active_symbols)) {
          finish(new Error('Deriv did not return an active market list.'));
          return;
        }
        const records = response.active_symbols
          .filter((market) => market && typeof market.underlying_symbol === 'string'
            && market.market === 'synthetic_index'
            && botAllowedSymbols.has(market.underlying_symbol)
            && market.exchange_is_open === 1 && market.is_trading_suspended !== 1)
          .map((market) => ({
            market: market.market,
            submarket: market.submarket,
            symbol: market.underlying_symbol,
            displayName: market.underlying_symbol_name || market.underlying_symbol
          }))
          .filter((market) => typeof market.market === 'string'
            && typeof market.submarket === 'string')
          .sort((first, second) => first.displayName.localeCompare(second.displayName));
        if (!records.length) {
          finish(new Error('Deriv did not report any open, non-suspended markets.'));
          return;
        }
        finish(null, records);
      });
      socket.addEventListener('error', () => finish(new Error('Could not connect to Deriv for the active market list.')));
      socket.addEventListener('close', () => {
        if (!settled) finish(new Error('Deriv closed the market list connection before responding.'));
      });
    }).then((records) => {
      botMarketRecords = records;
      botMarketsLoaded = true;
      botMarketLoadError = '';
      return '';
    }).catch((error) => {
      botMarketRecords = fallbackBotMarkets;
      botMarketsLoaded = false;
      botMarketLoadError = error.message;
      return error.message;
    }).finally(() => {
      botMarketLoadPromise = null;
    });

    return botMarketLoadPromise;
  }

  function populateBotMarkets() {
    marketSelect.replaceChildren();
    botMarketRecords.forEach((market) => {
      const option = document.createElement('option');
      option.value = market.symbol;
      option.textContent = `${market.displayName} (${market.symbol})`;
      marketSelect.append(option);
    });
    if (!botMarketRecords.length) {
      throw new Error('No supported synthetic markets are available for this bot.');
    }
    marketSelect.value = botMarketRecords.some((market) => market.symbol === 'stpRNG4')
      ? 'stpRNG4'
      : botMarketRecords[0].symbol;
  }

  function addFields(input, fields) {
    fields.forEach(({ name, field }) => input.appendField(field, name));
  }

  const sectionBlockTitles = {
    trade_definition: '1. Trade parameters',
    before_purchase: '2. Purchase conditions',
    during_purchase: '3. Sell conditions',
    sell_conditions: '3. Sell conditions',
    after_purchase: '4. Restart trading conditions',
    restart_trading_conditions: '4. Restart trading conditions'
  };

  function getBlockTitle(type) {
    return sectionBlockTitles[type]
      || type.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  }

  function registerEditableBlocks(xmlDocument) {
    const instances = Array.from(xmlDocument.getElementsByTagNameNS('*', 'block'));
    const blockAttributes = new Map();
    const mutationById = new Map();
    const definitions = new Map();

    instances.forEach((blockElement) => {
      const type = blockElement.getAttribute('type');
      const id = blockElement.getAttribute('id');
      if (id) {
        blockAttributes.set(id, {
          deletable: blockElement.getAttribute('deletable'),
          movable: blockElement.getAttribute('movable')
        });
        const mutation = Array.from(blockElement.children)
          .find((child) => child.localName === 'mutation');
        if (mutation) mutationById.set(id, mutation.cloneNode(true));
      }

      const isDerivTextJoin = type === 'text_join'
        && Array.from(blockElement.children).some((child) =>
          child.localName === 'field' && child.getAttribute('name') === 'VARIABLE'
        )
        && Array.from(blockElement.children).some((child) =>
          child.localName === 'statement' && child.getAttribute('name') === 'STACK'
        );
      if (!type || (Blockly.Blocks[type] && !isDerivTextJoin)) return;

      let definition = definitions.get(type);
      if (!definition) {
        definition = { roles: new Set(), fields: new Map(), inputs: new Map(), hasNext: false };
        definitions.set(type, definition);
      }

      const parentName = blockElement.parentElement && blockElement.parentElement.localName;
      if (parentName === 'value') definition.roles.add('output');
      else if (parentName === 'statement' || parentName === 'next') definition.roles.add('statement');
      else definition.roles.add('top');

      Array.from(blockElement.children).forEach((child) => {
        if (child.localName === 'field') {
          if (!definition.fields.has(child.getAttribute('name'))) {
            definition.fields.set(child.getAttribute('name'), child);
          }
          return;
        }

        if (child.localName === 'next') {
          definition.hasNext = true;
          return;
        }

        if (child.localName !== 'value' && child.localName !== 'statement') return;
        const name = child.getAttribute('name');
        let input = definition.inputs.get(name);
        if (!input) {
          input = { kind: child.localName, fields: new Map() };
          definition.inputs.set(name, input);
        }
        Array.from(child.children)
          .filter((field) => field.localName === 'field')
          .forEach((field) => {
            if (!input.fields.has(field.getAttribute('name'))) {
              input.fields.set(field.getAttribute('name'), field);
            }
          });
      });
    });

    definitions.forEach((definition, type) => {
      const title = getBlockTitle(type);
      Blockly.Blocks[type] = {
        init() {
          this.setColour('#e9eef5');
          this.setInputsInline(false);
          this.setTooltip(title);

          const topFields = Array.from(definition.fields.values()).map(blockField);
          const topInput = this.appendDummyInput().appendField(title);
          addFields(topInput, topFields);

          definition.inputs.forEach((inputDefinition, name) => {
            const input = inputDefinition.kind === 'value'
              ? this.appendValueInput(name)
              : this.appendStatementInput(name);
            input.appendField(name.replace(/[_-]+/g, ' '));
            addFields(input, Array.from(inputDefinition.fields.values()).map(blockField));
          });

          if (definition.roles.has('output')) {
            this.setOutput(true);
          } else if (definition.roles.has('statement')) {
            this.setPreviousStatement(true);
            this.setNextStatement(true);
          } else if (definition.hasNext) {
            this.setNextStatement(true);
          }
        },

        domToMutation(mutation) {
          this.botMutation = mutation.cloneNode(true);
        },

        mutationToDom() {
          const mutation = mutationById.get(this.id) || this.botMutation;
          return mutation ? mutation.cloneNode(true) : null;
        }
      };
    });

    instances.forEach((blockElement) => {
      const type = blockElement.getAttribute('type');
      const id = blockElement.getAttribute('id');
      const attributes = id && blockAttributes.get(id);
      const definition = Blockly.Blocks[type];
      if (!attributes || !definition || definition.botAttributesApplied) return;

      const originalInit = definition.init;
      definition.init = function () {
        originalInit.call(this);
        const blockAttributesForInstance = blockAttributes.get(this.id);
        if (!blockAttributesForInstance) return;
        if (blockAttributesForInstance.deletable === 'false') this.setDeletable(false);
        if (blockAttributesForInstance.movable === 'false') this.setMovable(false);
      };
      definition.botAttributesApplied = true;
    });
  }

  function makeToolbox(searchTerm) {
    const blockTypes = Array.from(runnableBlockTypes).filter((type) => Blockly.Blocks[type]);
    const categories = [
      { name: 'Trade setup', colour: '#1749b8', matches: (type) => type.startsWith('trade_definition') },
      { name: 'Entry rules', colour: '#1749b8', matches: (type) => ['before_purchase', 'purchase', 'read_ohlc'].includes(type) },
      { name: 'Conditions', colour: '#5c6e86', matches: (type) => ['controls_if', 'logic_compare'].includes(type) },
      { name: 'Values and variables', colour: '#4b728f', matches: (type) => ['variables_get', 'variables_set', 'math_number', 'text'].includes(type) }
    ];
    const query = String(searchTerm || '').trim().toLowerCase();
    const assigned = new Set();
    const contents = [];
    categories.forEach((category) => {
      const available = blockTypes.filter((type) => !assigned.has(type) && category.matches(type));
      const categoryMatches = query && category.name.toLowerCase().includes(query);
      const matching = available.filter((type) => !query || categoryMatches
        || type.toLowerCase().includes(query) || getBlockTitle(type).toLowerCase().includes(query));
      if (!matching.length) return;
      matching.forEach((type) => assigned.add(type));
      contents.push({
        kind: 'category',
        name: category.name,
        colour: category.colour,
        contents: matching.map((type) => ({ kind: 'block', type }))
      });
    });
    return {
      kind: 'categoryToolbox',
      contents
    };
  }

  function ensureToolboxHeader() {
    if (!workspace) return;
    const toolboxElement = workspaceElement.querySelector('.blocklyToolboxDiv');
    if (!toolboxElement || toolboxElement.querySelector('.bot-toolbox-header')) return;

    const header = document.createElement('div');
    header.className = 'bot-toolbox-header';
    const title = document.createElement('strong');
    title.textContent = 'Blocks menu';
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search';
    search.setAttribute('aria-label', 'Search blocks');
    search.value = toolboxSearchTerm;
    search.addEventListener('input', () => {
      toolboxSearchTerm = search.value;
      if (!workspace || !blockLibraryXmlDocument) return;
      try {
        workspace.updateToolbox(makeToolbox(toolboxSearchTerm));
        ensureToolboxHeader();
      } catch (error) {
        setStatus(`Could not filter the block menu: ${error.message}`, 'error');
      }
    });
    header.append(title, search);
    toolboxElement.prepend(header);
  }

  function resizeWorkspace() {
    if (workspace && window.Blockly) Blockly.svgResize(workspace);
  }

  function setToolboxVisibility(visible) {
    if (!workspace) return;
    const toolbox = workspace.getToolbox();
    if (!toolbox) {
      setStatus('The Blocks Menu is unavailable for this workspace.', 'error');
      return;
    }
    toolboxVisible = visible;
    toolbox.setVisible(toolboxVisible);
    toolboxToggleButton.setAttribute('aria-expanded', String(toolboxVisible));
    window.requestAnimationFrame(resizeWorkspace);
  }

  toolboxToggleButton.addEventListener('click', () => {
    setToolboxVisibility(!toolboxVisible);
  });

  function syncBotMarketFields(event) {
    if (event.type !== Blockly.Events.BLOCK_CHANGE || event.element !== 'field'
        || event.name !== 'SYMBOL_LIST' || !workspace) return;
    const block = workspace.getBlockById(event.blockId);
    if (!block || block.type !== 'trade_definition_market') return;
    const market = botMarketRecords.find((record) => record.symbol === block.getFieldValue('SYMBOL_LIST'));
    if (!market) return;
    if (block.getFieldValue('MARKET_LIST') !== market.market) {
      block.setFieldValue(market.market, 'MARKET_LIST');
    }
    if (block.getFieldValue('SUBMARKET_LIST') !== market.submarket) {
      block.setFieldValue(market.submarket, 'SUBMARKET_LIST');
    }
  }

  function runWorkspaceAction(action) {
    if (!workspace) return;
    try {
      if (action === 'undo') workspace.undo(false);
      else if (action === 'redo') workspace.undo(true);
      else if (action === 'center') workspace.zoomToFit();
      else if (action === 'zoom-in') workspace.zoomCenter(1);
      else if (action === 'zoom-out') workspace.zoomCenter(-1);
    } catch (error) {
      setStatus(`Could not ${action.replace('-', ' ')} the workspace: ${error.message}`, 'error');
    }
  }

  function enableWorkspaceEditing() {
    if (!workspace) return;
    workspace.addChangeListener((event) => {
      syncBotMarketFields(event);
      if (isLoading || event.isUiEvent || !event.recordUndo) return;
      if (isBotRunning || isBotTrading) {
        stopBot();
        setBotStatus('Bot stopped because its blocks changed. Review the edits before starting again.', 'error');
      }
      runConfirmation.checked = false;
      try {
        botStrategy = compileBotStrategy();
        botRunnerAvailable = true;
      } catch {
        botStrategy = null;
        botRunnerAvailable = false;
      }
      if (botRunnerAvailable) {
        setStatus('Bot blocks updated. Review the edits and download the XML to save them.', 'success');
      } else {
        setStatus('Bot blocks updated. This configuration is editable and exportable, but demo Run is not supported.', 'success');
      }
      downloadButton.disabled = false;
      updateBotControls();
    });
  }

  function getVariableName(block, fieldName) {
    const variable = workspace.getVariableById(block.getFieldValue(fieldName));
    return variable ? variable.name : '';
  }

  function evaluateValueBlock(block, variables) {
    if (!block) throw new Error('A required bot value block is missing.');
    if (block.type === 'math_number') {
      const value = Number(block.getFieldValue('NUM'));
      if (!Number.isFinite(value)) throw new Error('The bot contains an invalid number.');
      return value;
    }
    if (block.type === 'text') return block.getFieldValue('TEXT') || '';
    if (block.type === 'variables_get') {
      const name = getVariableName(block, 'VAR');
      if (!variables.has(name)) throw new Error(`The bot variable "${name}" has no initialized value.`);
      return variables.get(name);
    }
    if (block.type === 'math_arithmetic') {
      const first = Number(evaluateValueBlock(block.getInputTargetBlock('A'), variables));
      const second = Number(evaluateValueBlock(block.getInputTargetBlock('B'), variables));
      const operations = {
        ADD: () => first + second,
        MINUS: () => first - second,
        MULTIPLY: () => first * second,
        DIVIDE: () => first / second,
        POWER: () => first ** second
      };
      const operation = operations[block.getFieldValue('OP')];
      const result = operation && operation();
      if (!Number.isFinite(result)) throw new Error('The bot contains an unsupported or invalid arithmetic value.');
      return result;
    }
    throw new Error(`The bot value block "${block.type}" is not supported by this demo runner.`);
  }

  function readComparison(block, expectedOperator) {
    if (!block || block.type !== 'logic_compare' || block.getFieldValue('OP') !== expectedOperator) {
      throw new Error('The edited candle conditions are not supported by this demo runner.');
    }
    const left = block.getInputTargetBlock('A');
    const right = block.getInputTargetBlock('B');
    if (!left || !right || left.type !== 'read_ohlc' || right.type !== 'read_ohlc'
        || left.getFieldValue('OHLCFIELD_LIST') !== 'close'
        || right.getFieldValue('OHLCFIELD_LIST') !== 'open') {
      throw new Error('The runner requires the bot’s candle close/open comparison blocks.');
    }
  }

  function compileBotStrategy() {
    const blocks = workspace.getAllBlocks(false).filter((block) => !block.isShadow());
    const expectedBlockCounts = new Map([
      ['trade_definition', 1],
      ['trade_definition_market', 1],
      ['trade_definition_tradetype', 1],
      ['trade_definition_contracttype', 1],
      ['trade_definition_candleinterval', 1],
      ['trade_definition_restartbuysell', 1],
      ['trade_definition_restartonerror', 1],
      ['trade_definition_tradeoptions', 2],
      ['before_purchase', 1],
      ['purchase', 2],
      ['read_ohlc', 4],
      ['controls_if', 2],
      ['logic_compare', 4],
      ['variables_get', 4],
      ['variables_set', 8],
      ['math_number', 6],
      ['text', 4]
    ]);
    const blockCounts = new Map();
    blocks.forEach((block) => {
      blockCounts.set(block.type, (blockCounts.get(block.type) || 0) + 1);
    });
    const unsupportedBlock = blocks.find((block) => !runnableBlockTypes.has(block.type));
    const blockCountsMatch = Array.from(expectedBlockCounts).every(([type, expected]) =>
      blockCounts.get(type) === expected
    );
    const rootBlocks = workspace.getTopBlocks(false);
    if (unsupportedBlock || !blockCountsMatch || rootBlocks.length !== 2
        || !rootBlocks.some((block) => block.type === 'trade_definition')
        || !rootBlocks.some((block) => block.type === 'before_purchase')) {
      throw new Error('This demo runner supports the bounded previous-candle Rise/Fall flow only. Remove unsupported or extra blocks before running.');
    }

    const tradeDefinition = blocks.find((block) => block.type === 'trade_definition');
    const marketBlock = blocks.find((block) => block.type === 'trade_definition_market');
    const tradeTypeBlock = blocks.find((block) => block.type === 'trade_definition_tradetype');
    const intervalBlock = blocks.find((block) => block.type === 'trade_definition_candleinterval');
    const contractBlock = blocks.find((block) => block.type === 'trade_definition_contracttype');
    const tradeOptions = blocks.filter((block) => block.type === 'trade_definition_tradeoptions');
    const beforePurchase = blocks.find((block) => block.type === 'before_purchase');
    if (!tradeDefinition || !marketBlock || !tradeTypeBlock || !intervalBlock || !contractBlock
        || !tradeOptions.length || !beforePurchase) {
      throw new Error('The selected blocks do not contain the supported Step Index candle strategy structure.');
    }

    const variables = new Map();
    let initializer = tradeDefinition.getInputTargetBlock('INITIALIZATION');
    while (initializer) {
      if (initializer.type === 'variables_set') {
        const name = getVariableName(initializer, 'VAR');
        variables.set(name, evaluateValueBlock(initializer.getInputTargetBlock('VALUE'), variables));
      }
      initializer = initializer.getNextBlock();
    }

    const symbol = marketBlock.getFieldValue('SYMBOL_LIST');
    const market = botMarketRecords.find((record) => record.symbol === symbol);
    const candleInterval = Number(intervalBlock.getFieldValue('CANDLEINTERVAL_LIST'));
    if (!market || marketBlock.getFieldValue('MARKET_LIST') !== market.market
        || marketBlock.getFieldValue('SUBMARKET_LIST') !== market.submarket
        || !botAllowedSymbols.has(symbol) || market.market !== 'synthetic_index'
        || candleInterval !== 60
        || tradeTypeBlock.getFieldValue('TRADETYPECAT_LIST') !== 'callput'
        || tradeTypeBlock.getFieldValue('TRADETYPE_LIST') !== 'callput'
        || contractBlock.getFieldValue('TYPE_LIST') !== 'both') {
      throw new Error('The demo runner requires an active Deriv market, matching market categories, Rise/Fall, and 60-second candles.');
    }

    const firstOptions = tradeOptions[0];
    const durationUnit = firstOptions.getFieldValue('DURATIONTYPE_LIST');
    const duration = Number(evaluateValueBlock(firstOptions.getInputTargetBlock('DURATION'), variables));
    const initialStake = Number(evaluateValueBlock(firstOptions.getInputTargetBlock('AMOUNT'), variables));
    if (durationUnit !== 't' || !Number.isInteger(duration) || duration < 1 || duration > 10
        || !Number.isFinite(initialStake) || initialStake < 0.01 || initialStake > botStakeLimit) {
      throw new Error(`The demo runner requires a tick duration and an initial stake from 0.01 to ${botStakeLimit}.`);
    }
    tradeOptions.forEach((options) => {
      if (options.getFieldValue('DURATIONTYPE_LIST') !== durationUnit
          || Number(evaluateValueBlock(options.getInputTargetBlock('DURATION'), variables)) !== duration
          || Number(evaluateValueBlock(options.getInputTargetBlock('AMOUNT'), variables)) !== initialStake) {
        throw new Error('The bot’s trade options must use the same duration and initialized stake.');
      }
    });

    const martingale = Number(variables.get('Loss multiplier'));
    const takeProfit = Number(variables.get('Take profit'));
    const stopOnProfit = Number(variables.get('Stop on profit'));
    const stopLoss = Number(variables.get('Stop loss'));
    if (!Number.isFinite(martingale) || martingale < 1 || martingale > 10
        || !Number.isFinite(takeProfit) || takeProfit <= 0 || takeProfit > botStakeLimit
        || !Number.isFinite(stopOnProfit) || stopOnProfit <= 0 || stopOnProfit > botStakeLimit
        || !Number.isFinite(stopLoss) || stopLoss <= 0 || stopLoss > botStakeLimit
        || initialStake > stopLoss) {
      throw new Error(`Use a loss multiplier from 1 to 10, profit/loss limits up to ${botStakeLimit}, and an initial stake no greater than the loss limit.`);
    }

    const candleRules = tradeDefinition.getInputTargetBlock('SUBMARKET');
    if (!candleRules || candleRules.type !== 'controls_if') {
      throw new Error('The bot’s candle-direction rules are not supported.');
    }
    readComparison(candleRules.getInputTargetBlock('IF0'), 'GTE');
    readComparison(candleRules.getInputTargetBlock('IF1'), 'LT');
    const risingAssignment = candleRules.getInputTargetBlock('DO0');
    const fallingAssignment = candleRules.getInputTargetBlock('DO1');
    if (!risingAssignment || risingAssignment.type !== 'variables_set'
        || !fallingAssignment || fallingAssignment.type !== 'variables_set') {
      throw new Error('The bot’s candle-direction assignments are not supported.');
    }
    const candleVariable = getVariableName(risingAssignment, 'VAR');
    if (!candleVariable || candleVariable !== getVariableName(fallingAssignment, 'VAR')) {
      throw new Error('The bot’s candle-direction variable is invalid.');
    }
    const risingLabel = evaluateValueBlock(risingAssignment.getInputTargetBlock('VALUE'), variables);
    const fallingLabel = evaluateValueBlock(fallingAssignment.getInputTargetBlock('VALUE'), variables);

    const purchaseRules = beforePurchase.getInputTargetBlock('BEFOREPURCHASE_STACK');
    if (!purchaseRules || purchaseRules.type !== 'controls_if') {
      throw new Error('The bot’s Rise/Fall purchase rules are not supported.');
    }
    const purchaseByCandle = new Map();
    [0, 1].forEach((index) => {
      const condition = purchaseRules.getInputTargetBlock(`IF${index}`);
      const action = purchaseRules.getInputTargetBlock(`DO${index}`);
      const left = condition && condition.getInputTargetBlock('A');
      const right = condition && condition.getInputTargetBlock('B');
      if (!condition || condition.type !== 'logic_compare' || condition.getFieldValue('OP') !== 'EQ'
          || !left || left.type !== 'variables_get' || getVariableName(left, 'VAR') !== candleVariable
          || !right || right.type !== 'text' || !action || action.type !== 'purchase') {
        throw new Error('The bot’s purchase conditions are not supported.');
      }
      const candleName = right.getFieldValue('TEXT');
      const contractType = action.getFieldValue('PURCHASE_LIST');
      if (!['Green', 'Red'].includes(candleName) || !['CALL', 'PUT'].includes(contractType)) {
        throw new Error('The bot’s purchase type must be Rise or Fall.');
      }
      purchaseByCandle.set(candleName, contractType);
    });

    const risingContract = purchaseByCandle.get(risingLabel);
    const fallingContract = purchaseByCandle.get(fallingLabel);
    if (!risingContract || !fallingContract || risingLabel === fallingLabel) {
      throw new Error('The bot does not define distinct Rise/Fall trades for both candle directions.');
    }

    return {
      symbol,
      candleInterval,
      duration,
      initialStake,
      martingale,
      takeProfit,
      stopOnProfit,
      stopLoss,
      risingContract,
      fallingContract
    };
  }

  function setBotStatus(message, state) {
    setStatus(message, state);
    runIndicator.dataset.state = isBotRunning ? 'running' : 'stopped';
  }

  function updateBotControls() {
    runButton.disabled = !workspace || needsReload || !botRunnerAvailable || !runConfirmation.checked
      || isBotStarting || isBotRunning || isBotTrading;
    stopButton.disabled = !isBotStarting && !isBotRunning;
    runConfirmation.disabled = !botRunnerAvailable || isBotStarting || isBotRunning || isBotTrading;
    reloadButton.disabled = isLoading || isBotStarting || isBotRunning || isBotTrading;
    [undoButton, redoButton, centerWorkspaceButton, zoomInButton, zoomOutButton]
      .filter(Boolean)
      .forEach((button) => { button.disabled = !workspace || isLoading || needsReload; });
    toolboxToggleButton.disabled = !workspace || isLoading || needsReload || !workspace.getToolbox();
    runIndicator.dataset.state = isBotRunning ? 'running' : 'stopped';
    if (runStateElement) {
      runStateElement.textContent = isBotTrading
        ? 'Demo contract in progress'
        : isBotStarting
          ? 'Checking demo account'
          : isBotRunning
            ? 'Bot is running'
            : 'Bot is not running';
    }
  }

  async function requestBotApi(url, options) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options && options.headers),
        ...(options && options.body ? { 'Content-Type': 'application/json' } : {})
      }
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Demo bot request failed (${response.status}).`);
    return result;
  }

  function closeBotFeed() {
    window.clearInterval(botHeartbeat);
    botHeartbeat = null;
    if (botSocket && botSocket.readyState < window.WebSocket.CLOSING) botSocket.close();
    botSocket = null;
    botHistoryLoaded = false;
    currentBotCandle = null;
  }

  function failBotRun(message) {
    isBotStarting = false;
    isBotRunning = false;
    closeBotFeed();
    runConfirmation.checked = false;
    setBotStatus(message, 'error');
    updateBotControls();
  }

  function stopBot() {
    if (!isBotStarting && !isBotRunning) return;
    if (isBotStarting) botRunGeneration += 1;
    isBotStarting = false;
    isBotRunning = false;
    closeBotFeed();
    runConfirmation.checked = false;
    setBotStatus(
      isBotTrading
        ? 'Stopped. The open demo contract will settle, but no new trades will start.'
        : 'Bot stopped. No new demo trades will start.',
      'success'
    );
    updateBotControls();
  }

  function startBotFeed(generation) {
    setBotStatus('Connecting to Deriv’s public candle and tick feed…');
    try {
      botSocket = new window.WebSocket(publicFeedUrl);
    } catch (error) {
      failBotRun(`Could not start the market feed: ${error.message}`);
      return;
    }

    const activeSocket = botSocket;
    activeSocket.addEventListener('open', () => {
      if (generation !== botRunGeneration || !isBotRunning) return;
      try {
        activeSocket.send(JSON.stringify({
          ticks_history: botStrategy.symbol,
          end: 'latest',
          count: 3,
          style: 'candles',
          granularity: botStrategy.candleInterval,
          req_id: 1
        }));
        activeSocket.send(JSON.stringify({
          ticks: botStrategy.symbol,
          subscribe: 1,
          req_id: 2
        }));
      } catch (error) {
        failBotRun(`Could not request the bot market feed: ${error.message}`);
      }
      botHeartbeat = window.setInterval(() => {
        if (activeSocket.readyState !== window.WebSocket.OPEN) return;
        try {
          activeSocket.send(JSON.stringify({ ping: 1, req_id: 3 }));
        } catch (error) {
          failBotRun(`The bot market feed stopped: ${error.message}`);
        }
      }, 45_000);
    });

    activeSocket.addEventListener('message', (event) => {
      if (generation !== botRunGeneration || activeSocket !== botSocket || !isBotRunning) return;
      let response;
      try {
        response = JSON.parse(event.data);
      } catch (_error) {
        failBotRun('Deriv returned an unreadable bot market update.');
        return;
      }
      if (response.error) {
        failBotRun(`Deriv market feed error: ${response.error.message || 'request rejected'}`);
        return;
      }
      if (response.echo_req && response.echo_req.ticks_history && Array.isArray(response.candles)) {
        const history = response.candles
          .map((candle) => ({
            epoch: Number(candle.epoch),
            open: Number(candle.open),
            close: Number(candle.close)
          }))
          .filter((candle) => Number.isFinite(candle.epoch)
            && Number.isFinite(candle.open) && Number.isFinite(candle.close))
          .sort((first, second) => first.epoch - second.epoch);
        const latest = history[history.length - 1];
        if (!latest) {
          failBotRun('Deriv did not return usable candle history for this bot.');
          return;
        }
        currentBotCandle = latest;
        botHistoryLoaded = true;
        setBotStatus('Demo bot running · waiting for the next completed 60-second candle.', 'success');
      }
      if (response.msg_type === 'tick' && response.tick) handleBotTick(response.tick, generation);
    });

    activeSocket.addEventListener('error', () => {
      if (generation === botRunGeneration && isBotRunning) {
        failBotRun('The Deriv bot market feed disconnected.');
      }
    });
    activeSocket.addEventListener('close', () => {
      if (generation === botRunGeneration && isBotRunning) {
        failBotRun('The Deriv bot market feed closed. No more demo trades will start.');
      }
    });
  }

  function handleBotTick(tick, generation) {
    const epoch = Number(tick.epoch);
    const quote = Number(tick.quote);
    if (!Number.isFinite(epoch) || !Number.isFinite(quote)) return;
    const candleEpoch = Math.floor(epoch / botStrategy.candleInterval) * botStrategy.candleInterval;
    if (!currentBotCandle) {
      currentBotCandle = { epoch: candleEpoch, open: quote, close: quote };
      return;
    }
    if (candleEpoch < currentBotCandle.epoch) return;
    if (candleEpoch > currentBotCandle.epoch) {
      const closedCandle = currentBotCandle;
      currentBotCandle = { epoch: candleEpoch, open: quote, close: quote };
      if (botHistoryLoaded) processClosedBotCandle(closedCandle, generation);
      return;
    }
    currentBotCandle.close = quote;
  }

  async function waitForBotContract(contractId) {
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const result = await requestBotApi('/api/deriv/bot/contract', {
        method: 'POST',
        body: JSON.stringify({ contractId })
      });
      if (result.isSold) return result;
      await new Promise((resolve) => window.setTimeout(resolve, 2_000));
    }
    throw new Error('The demo contract did not settle within two minutes. Check the Deriv demo account before restarting.');
  }

  async function processClosedBotCandle(candle, generation) {
    if (!isBotRunning || generation !== botRunGeneration || isBotTrading) return;
    if (Date.now() < botPauseUntil) return;

    const contractType = candle.close >= candle.open
      ? botStrategy.risingContract
      : botStrategy.fallingContract;
    isBotTrading = true;
    updateBotControls();
    const amount = Number(botCurrentStake.toFixed(2));
    setBotStatus(`Demo candle closed · requesting ${contractType === 'CALL' ? 'Rise' : 'Fall'} quote · stake ${amount}.`);
    try {
      if (amount > Math.min(botStakeLimit, botStrategy.stopLoss)) {
        throw new Error('The next stake exceeds this bot’s demo stake limit. No order was placed.');
      }
      const order = await requestBotApi('/api/deriv/bot/trade', {
        method: 'POST',
        body: JSON.stringify({
          symbol: botStrategy.symbol,
          contractType,
          amount,
          duration: botStrategy.duration,
          confirm: true
        })
      });
      setBotStatus(`Demo contract ${order.contractId} is open · waiting for settlement.`);
      const outcome = await waitForBotContract(order.contractId);
      botTotalProfit += outcome.profit;
      const won = outcome.status === 'won' || outcome.profit > 0;
      botCurrentStake = won
        ? botStrategy.initialStake
        : Number((botCurrentStake * botStrategy.martingale).toFixed(2));

      if (botTotalProfit <= -botStrategy.stopLoss) {
        failBotRun(`Demo stop-loss reached · session result ${botTotalProfit.toFixed(2)} ${order.currency}.`);
        return;
      }
      if (botCurrentStake > Math.min(botStakeLimit, botStrategy.stopLoss)) {
        failBotRun(`Next demo stake exceeds the bot limit · session result ${botTotalProfit.toFixed(2)} ${order.currency}.`);
        return;
      }

      if (!isBotRunning || generation !== botRunGeneration) {
        setBotStatus(`Bot stopped · open demo contract settled (${outcome.status}) · session result ${botTotalProfit.toFixed(2)} ${order.currency}.`, 'success');
        return;
      }

      if (botTotalProfit >= botStrategy.takeProfit
          || (won && botTotalProfit >= botStrategy.stopOnProfit)) {
        botPauseUntil = Date.now() + 3_600_000;
        setBotStatus(`Bot profit target reached · pausing for 60 minutes · result ${botTotalProfit.toFixed(2)} ${order.currency}.`, 'success');
      } else {
        setBotStatus(`Demo contract ${outcome.status} · session result ${botTotalProfit.toFixed(2)} ${order.currency} · next stake ${botCurrentStake}.`, 'success');
      }
    } catch (error) {
      failBotRun(`Demo bot stopped: ${error.message}`);
    } finally {
      isBotTrading = false;
      updateBotControls();
      if (isBotRunning && generation === botRunGeneration && Date.now() >= botPauseUntil) {
        setBotStatus('Demo bot running · waiting for the next completed 60-second candle.', 'success');
      }
    }
  }

  async function startBot() {
    if (!workspace || needsReload || isBotRunning || isBotStarting || isBotTrading) return;
    try {
      botStrategy = compileBotStrategy();
      botRunnerAvailable = true;
    } catch {
      botStrategy = null;
      botRunnerAvailable = false;
      runConfirmation.checked = false;
      setBotStatus('This bot configuration is editable, but is not supported by the demo runner.', 'error');
      updateBotControls();
      return;
    }
    if (!runConfirmation.checked) {
      setBotStatus('Confirm demo-only automatic orders before starting the bot.', 'error');
      return;
    }

    setBuilderStep('review');
    const generation = ++botRunGeneration;
    isBotStarting = true;
    updateBotControls();
    setBotStatus('Checking the connected Deriv demo account…');
    try {
      const account = await requestBotApi('/api/deriv/trade/account');
      if (generation !== botRunGeneration) return;
      if (account.accountType !== 'demo' || account.isVirtual !== true) {
        throw new Error('Only a virtual demo Options account is supported. Live-money trading is disabled.');
      }

      botCurrentStake = botStrategy.initialStake;
      botTotalProfit = 0;
      botPauseUntil = 0;
      isBotStarting = false;
      isBotRunning = true;
      runConfirmation.checked = false;
      accountStatusElement.textContent = `Connected · demo Options account · ${account.currency}. Live-money trading is disabled.`;
      delete accountStatusElement.dataset.state;
      updateBotControls();
      startBotFeed(generation);
    } catch (error) {
      if (generation !== botRunGeneration) return;
      isBotStarting = false;
      runConfirmation.checked = false;
      accountStatusElement.textContent = error.message.includes('Log in')
        ? 'Log in with Deriv or use a demo API token before running this bot.'
        : 'Demo account check failed.';
      accountStatusElement.dataset.state = 'error';
      setBotStatus(`Could not start the demo bot: ${error.message}`, 'error');
      updateBotControls();
    }
  }

  function getDirectXmlChild(parent, localName, attributeName, attributeValue) {
    return Array.from(parent.children).find((child) =>
      child.localName === localName
      && (attributeName === undefined || child.getAttribute(attributeName) === attributeValue)
    );
  }

  function setBlockField(xmlDocument, type, fieldName, value) {
    const block = Array.from(xmlDocument.getElementsByTagNameNS('*', 'block'))
      .find((element) => element.getAttribute('type') === type);
    const field = block && getDirectXmlChild(block, 'field', 'name', fieldName);
    if (!field) throw new Error(`The scratch bot definition is missing ${type}.${fieldName}.`);
    field.textContent = String(value);
  }

  function setVariableNumber(xmlDocument, variableName, value) {
    const assignments = Array.from(xmlDocument.getElementsByTagNameNS('*', 'block'))
      .filter((block) => block.getAttribute('type') === 'variables_set');
    let updated = false;
    assignments.forEach((assignment) => {
      const variableField = getDirectXmlChild(assignment, 'field', 'name', 'VAR');
      if (!variableField || variableField.textContent !== variableName) return;
      const valueInput = getDirectXmlChild(assignment, 'value', 'name', 'VALUE');
      const numberBlock = valueInput && Array.from(valueInput.getElementsByTagNameNS('*', 'block'))
        .find((block) => block.getAttribute('type') === 'math_number');
      const numberField = numberBlock && getDirectXmlChild(numberBlock, 'field', 'name', 'NUM');
      if (!numberField) throw new Error(`The scratch bot is missing the number for ${variableName}.`);
      numberField.textContent = String(value);
      updated = true;
    });
    if (!updated) throw new Error(`The scratch bot is missing the ${variableName} setting.`);
  }

  function setTradeDuration(xmlDocument, duration) {
    const optionBlocks = Array.from(xmlDocument.getElementsByTagNameNS('*', 'block'))
      .filter((block) => block.getAttribute('type') === 'trade_definition_tradeoptions');
    if (optionBlocks.length !== 2) throw new Error('The scratch bot needs two Rise/Fall trade options.');
    optionBlocks.forEach((optionBlock) => {
      const durationInput = getDirectXmlChild(optionBlock, 'value', 'name', 'DURATION');
      const numberBlock = durationInput && Array.from(durationInput.children)
        .find((element) => ['block', 'shadow'].includes(element.localName)
          && element.getAttribute('type') === 'math_number');
      const numberField = numberBlock && getDirectXmlChild(numberBlock, 'field', 'name', 'NUM');
      if (!numberField) throw new Error('The scratch bot is missing a trade duration.');
      numberField.textContent = String(duration);
    });
  }

  function setCandleDirectionLabels(xmlDocument) {
    const candleAssignments = Array.from(xmlDocument.getElementsByTagNameNS('*', 'block'))
      .filter((block) => block.getAttribute('type') === 'variables_set')
      .filter((block) => {
        const field = getDirectXmlChild(block, 'field', 'name', 'VAR');
        return field && field.textContent === 'Candle';
      });
    if (candleAssignments.length !== 2) throw new Error('The scratch bot needs two previous-candle rules.');
    candleAssignments.forEach((assignment, index) => {
      const valueInput = getDirectXmlChild(assignment, 'value', 'name', 'VALUE');
      const textBlock = valueInput && Array.from(valueInput.getElementsByTagNameNS('*', 'block'))
        .find((block) => block.getAttribute('type') === 'text');
      const textField = textBlock && getDirectXmlChild(textBlock, 'field', 'name', 'TEXT');
      if (!textField) throw new Error('The scratch bot is missing a candle direction.');
      textField.textContent = index === 0 ? 'Green' : 'Red';
    });
  }

  function removeXmlBlock(block) {
    const parent = block.parentElement;
    const next = getDirectXmlChild(block, 'next');
    const successor = next && Array.from(next.children)
      .find((child) => ['block', 'shadow'].includes(child.localName));
    if (successor) {
      next.removeChild(successor);
      parent.insertBefore(successor, block);
    }
    parent.removeChild(block);
    if (parent.localName === 'next' && !parent.children.length) {
      parent.parentElement.removeChild(parent);
    }
  }

  function createScratchBotDocument(settings) {
    const xmlDocument = blockLibraryXmlDocument.cloneNode(true);
    const xmlRoot = xmlDocument.documentElement || xmlDocument;
    Array.from(xmlRoot.children)
      .filter((element) => element.localName === 'block'
        && !['trade_definition', 'before_purchase'].includes(element.getAttribute('type')))
      .forEach(removeXmlBlock);

    const authorBlock = Array.from(xmlDocument.getElementsByTagNameNS('*', 'block'))
      .find((block) => {
        if (block.getAttribute('type') !== 'text_print') return false;
        return Array.from(block.getElementsByTagNameNS('*', 'field'))
          .some((field) => field.getAttribute('name') === 'TEXT'
            && field.textContent === 'Strategy template by ChichiTrades');
      });
    if (authorBlock) removeXmlBlock(authorBlock);

    const market = botMarketRecords.find((record) => record.symbol === settings.symbol);
    if (!market || !botAllowedSymbols.has(market.symbol)) {
      throw new Error('Choose an active supported synthetic market.');
    }
    setBlockField(xmlDocument, 'trade_definition_market', 'MARKET_LIST', market.market);
    setBlockField(xmlDocument, 'trade_definition_market', 'SUBMARKET_LIST', market.submarket);
    setBlockField(xmlDocument, 'trade_definition_market', 'SYMBOL_LIST', market.symbol);
    setBlockField(xmlDocument, 'trade_definition_candleinterval', 'CANDLEINTERVAL_LIST', '60');
    setVariableNumber(xmlDocument, 'Initial stake', settings.stake);
    setVariableNumber(xmlDocument, 'Stake', settings.stake);
    setVariableNumber(xmlDocument, 'Loss multiplier', settings.multiplier);
    setVariableNumber(xmlDocument, 'Stop loss', settings.stopLoss);
    setVariableNumber(xmlDocument, 'Take profit', settings.takeProfit);
    setVariableNumber(xmlDocument, 'Stop on profit', settings.takeProfit);
    setTradeDuration(xmlDocument, settings.duration);
    setCandleDirectionLabels(xmlDocument);
    return xmlDocument;
  }

  function setBuilderStep(activeStep) {
    document.querySelectorAll('[data-builder-step]').forEach((item) => {
      const isActive = item.dataset.builderStep === activeStep;
      const isComplete = ['setup', 'rules', 'review'].indexOf(item.dataset.builderStep)
        < ['setup', 'rules', 'review'].indexOf(activeStep);
      if (isActive) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      if (isComplete) item.dataset.state = 'complete';
      else delete item.dataset.state;
    });
  }

  function createBotFromSetup(event) {
    event.preventDefault();
    if (!createForm.reportValidity()) return;
    if (!workspace || !blockLibraryXmlDocument) {
      setStatus('The block editor is still loading. Try building the bot again in a moment.', 'error');
      return;
    }
    const name = document.getElementById('bot-create-name').value.trim();
    const settings = {
      symbol: marketSelect.value,
      duration: Number(document.getElementById('bot-create-duration').value),
      stake: Number(document.getElementById('bot-create-stake').value),
      multiplier: Number(document.getElementById('bot-create-multiplier').value),
      stopLoss: Number(document.getElementById('bot-create-stop-loss').value),
      takeProfit: Number(document.getElementById('bot-create-take-profit').value)
    };
    if (!name || !Number.isInteger(settings.duration) || settings.duration < 1 || settings.duration > 10
        || !Number.isFinite(settings.stake) || settings.stake < 0.01 || settings.stake > botStakeLimit
        || settings.stake > settings.stopLoss
        || !Number.isFinite(settings.multiplier) || settings.multiplier < 1 || settings.multiplier > 10
        || !Number.isFinite(settings.stopLoss) || settings.stopLoss < 0.01 || settings.stopLoss > botStakeLimit
        || !Number.isFinite(settings.takeProfit) || settings.takeProfit < 0.01 || settings.takeProfit > botStakeLimit) {
      setStatus(`Check the bot settings. Stakes and session limits must be 0.01–${botStakeLimit}, and the initial stake cannot exceed the stop loss.`, 'error');
      return;
    }

    try {
      const xmlDocument = createScratchBotDocument(settings);
      const recordUndo = Blockly.Events.getRecordUndo();
      isLoading = true;
      Blockly.Events.setRecordUndo(false);
      try {
        workspace.clear();
        Blockly.Xml.domToWorkspace(xmlDocument, workspace);
      } finally {
        Blockly.Events.setRecordUndo(recordUndo);
        isLoading = false;
      }

      currentBotName = name;
      currentBotFilename = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'deriv-bot';
      botNameElement.textContent = currentBotName;
      createFlow.hidden = true;
      workspaceFrame.hidden = false;
      needsReload = false;
      runConfirmation.checked = false;
      downloadButton.disabled = false;
      toolboxToggleButton.disabled = !workspace.getToolbox();
      try {
        botStrategy = compileBotStrategy();
        botRunnerAvailable = true;
        setStatus(`Built ${currentBotName} · ${workspace.getAllBlocks(false).filter((block) => !block.isShadow()).length} editable blocks. Review the rules before running on demo.`, 'success');
      } catch (error) {
        botStrategy = null;
        botRunnerAvailable = false;
        setStatus(`Bot created and can be exported, but the demo runner rejected it: ${error.message}`, 'error');
      }
      setBuilderStep('rules');
      updateBotControls();
      window.requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        resizeWorkspace();
        if (workspace) workspace.zoomToFit();
      });
    } catch (error) {
      isLoading = false;
      setStatus(`Could not build the bot: ${error.message}`, 'error');
    }
  }

  function resetBuilder() {
    if (!needsReload && workspace && !window.confirm('Start a new bot? Unsaved block edits will be discarded.')) return;
    if (workspace) {
      const recordUndo = Blockly.Events.getRecordUndo();
      isLoading = true;
      Blockly.Events.setRecordUndo(false);
      try {
        workspace.clear();
      } finally {
        Blockly.Events.setRecordUndo(recordUndo);
        isLoading = false;
      }
    }
    createForm.reset();
    marketSelect.value = botMarketRecords.some((market) => market.symbol === 'stpRNG4')
      ? 'stpRNG4'
      : botMarketRecords[0].symbol;
    currentBotName = 'New bot';
    currentBotFilename = 'my-deriv-bot';
    botNameElement.textContent = currentBotName;
    createFlow.hidden = false;
    workspaceFrame.hidden = true;
    downloadButton.disabled = true;
    toolboxToggleButton.disabled = true;
    botRunnerAvailable = false;
    botStrategy = null;
    needsReload = true;
    runConfirmation.checked = false;
    setBuilderStep('setup');
    setStatus('Set up a new bot to begin. No strategy template is loaded.');
    updateBotControls();
  }

  async function loadBot() {
    if (blockLibraryXmlDocument || isLoading) return;
    const generation = ++loadGeneration;
    isLoading = true;
    loadingElement.hidden = false;
    createFlow.hidden = true;
    workspaceFrame.hidden = true;
    downloadButton.disabled = true;
    botRunnerAvailable = false;
    runConfirmation.checked = false;
    updateBotControls();
    setStatus('Preparing the Deriv block builder…');

    try {
      if (!window.Blockly || !Blockly.Xml) throw new Error('The Blockly editor did not load. Refresh the page and try again.');
      const marketLoadError = await loadBotMarkets();
      if (generation !== loadGeneration) return;
      populateBotMarkets();
      const response = await fetch(blockLibraryUrl, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(`Could not load the Deriv block definitions (${response.status}).`);
      const xmlText = await response.text();
      if (generation !== loadGeneration) return;
      blockLibraryXmlDocument = Blockly.utils.xml.textToDom(xmlText);
      registerEditableBlocks(blockLibraryXmlDocument);
      toolboxSearchTerm = '';

      if (!workspace) {
        const neutralBlockStyle = {
          colourPrimary: '#e9eef5',
          colourSecondary: '#e0e7ef',
          colourTertiary: '#cbd5e1'
        };
        const builderTheme = Blockly.Theme.defineTheme('visionBotBuilder', {
          base: Blockly.Themes.Classic,
          blockStyles: {
            logic_blocks: neutralBlockStyle,
            loop_blocks: neutralBlockStyle,
            math_blocks: neutralBlockStyle,
            text_blocks: neutralBlockStyle,
            list_blocks: neutralBlockStyle,
            variable_blocks: neutralBlockStyle,
            variable_dynamic_blocks: neutralBlockStyle,
            procedure_blocks: neutralBlockStyle
          },
          componentStyles: {
            workspaceBackgroundColour: '#ffffff',
            toolboxBackgroundColour: '#f3f6fa',
            toolboxForegroundColour: '#334155',
            flyoutBackgroundColour: '#eef2f7',
            flyoutForegroundColour: '#334155',
            flyoutOpacity: 1,
            scrollbarColour: '#a8b4c4',
            scrollbarOpacity: 0.65,
            insertionMarkerColour: '#1749b8',
            insertionMarkerOpacity: 0.25,
            markerColour: '#1749b8',
            cursorColour: '#1749b8',
            selectedGlowColour: '#4a7fd1',
            selectedGlowOpacity: 0.15,
            replacementGlowColour: '#1749b8',
            replacementGlowOpacity: 0.15
          },
          fontStyle: { family: 'Manrope, Arial, sans-serif', weight: '500', size: 11 }
        });
        workspace = Blockly.inject(workspaceElement, {
          toolbox: makeToolbox(toolboxSearchTerm),
          media: 'node_modules/blockly/media/',
          theme: builderTheme,
          trashcan: true,
          scrollbars: true,
          zoom: { controls: true, wheel: true, startScale: 0.7, maxScale: 1.4, minScale: 0.14, scaleSpeed: 1.15 }
        });
        enableWorkspaceEditing();
      } else {
        workspace.updateToolbox(makeToolbox(toolboxSearchTerm));
      }
      const toolbox = workspace.getToolbox();
      if (toolbox) {
        toolbox.setVisible(toolboxVisible);
        toolboxToggleButton.setAttribute('aria-expanded', String(toolboxVisible));
      }
      toolboxToggleButton.disabled = true;
      ensureToolboxHeader();
      workspace.clear();

      needsReload = true;
      createFlow.hidden = false;
      loadingElement.hidden = true;
      const marketNote = marketLoadError
        ? ` Market list unavailable (${marketLoadError}); using the Step Index fallback.`
        : '';
      setStatus(`Choose market and risk settings to create a new bot. No strategy template is loaded.${marketNote}`, marketLoadError ? 'error' : 'success');
      setBuilderStep('setup');
      updateBotControls();
      window.requestAnimationFrame(resizeWorkspace);
    } catch (error) {
      isLoading = false;
      if (generation !== loadGeneration) return;
      loadingElement.hidden = true;
      createFlow.hidden = false;
      botRunnerAvailable = false;
      setStatus(`Could not prepare the block builder: ${error.message}`, 'error');
      updateBotControls();
    } finally {
      isLoading = false;
      updateBotControls();
    }
  }

  function downloadEditedBot() {
    if (!workspace || needsReload) return;
    try {
      const xmlText = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
      const checkWorkspace = new Blockly.Workspace();
      try {
        Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xmlText), checkWorkspace);
        if (checkWorkspace.getAllBlocks(false).length !== workspace.getAllBlocks(false).length) {
          throw new Error('The exported XML did not preserve all blocks.');
        }
      } finally {
        checkWorkspace.dispose();
      }

      const url = URL.createObjectURL(new Blob([xmlText], { type: 'text/xml' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${currentBotFilename}.xml`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus('Deriv-compatible bot XML downloaded. You can import the file into Deriv Bot.', 'success');
    } catch (error) {
      setStatus(`Could not export the edited bot: ${error.message}`, 'error');
    }
  }

  if (createForm) createForm.addEventListener('submit', createBotFromSetup);
  if (reloadButton) reloadButton.addEventListener('click', resetBuilder);
  if (downloadButton) downloadButton.addEventListener('click', downloadEditedBot);
  if (runButton) runButton.addEventListener('click', startBot);
  if (stopButton) stopButton.addEventListener('click', stopBot);
  if (runConfirmation) runConfirmation.addEventListener('change', updateBotControls);
  if (undoButton) undoButton.addEventListener('click', () => runWorkspaceAction('undo'));
  if (redoButton) redoButton.addEventListener('click', () => runWorkspaceAction('redo'));
  if (centerWorkspaceButton) centerWorkspaceButton.addEventListener('click', () => runWorkspaceAction('center'));
  if (zoomInButton) zoomInButton.addEventListener('click', () => runWorkspaceAction('zoom-in'));
  if (zoomOutButton) zoomOutButton.addEventListener('click', () => runWorkspaceAction('zoom-out'));
  window.addEventListener('vision:sectionchange', (event) => {
    if (event.detail.section === 'bot-builder') {
      let shouldShowGuide = false;
      try {
        shouldShowGuide = !window.localStorage.getItem(guideSeenKey);
      } catch (error) {
        setStatus(`Could not check the builder guide preference: ${error.message}`, 'error');
        shouldShowGuide = true;
      }
      const loading = blockLibraryXmlDocument ? Promise.resolve() : loadBot();
      loading.then(() => {
        if (shouldShowGuide && !document.getElementById('panel-bot-builder').hidden) openGuide();
      });
    }
    else if (event.detail.section !== 'bot-builder' && (isBotStarting || isBotRunning)) stopBot();
    if (event.detail.section === 'bot-builder') window.requestAnimationFrame(resizeWorkspace);
  });
  window.addEventListener('resize', resizeWorkspace);
  window.addEventListener('pagehide', () => {
    if (isBotStarting || isBotRunning) stopBot();
  });
})();
