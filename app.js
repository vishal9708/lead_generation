// API Configuration
const API_BASE = 'http://localhost:3000/api';

// Application State
const state = {
  isConnected: false,
  mode: 'REAL', // 'REAL' or 'SIMULATE'
  activeTab: 'tab-geography',
  activeView: 'view-campaign-setup', // 'view-campaign-setup', 'view-dashboard', 'view-inbox'
  criteria: {
    countries: ['United States', 'United Kingdom'],
    cities: [],
    industries: ['Software Development'],
    titles: ['Founder', 'CEO'],
    keywords: '',
    messageTemplate: "Hey {first_name}, I have been following you for a while, lets connect."
  },
  prospects: [],
  conversations: [],
  selectedConvoId: null,
  activeMessages: [], // Store currently loaded messages
  pendingMessages: {}, // Map of convoId -> array of outgoing messages
  stats: {
    connectionsSent: 0,
    messagesSent: 0,
    positiveReplies: 0
  },
  campaignRunning: false,
  campaignInterval: null,
  feedEngagement: {
    running: false,
    logs: [],
    stats: { postsScanned: 0, commentsWritten: 0 }
  }
};

let messagesPollInterval = null;
let globalStatusPollInterval = null;

// DOM Elements
const elements = {
  // Navigation
  navDashboard: document.getElementById('nav-dashboard'),
  navInbox: document.getElementById('nav-inbox'),
  navFeed: document.getElementById('nav-feed'),
  pageTitle: document.getElementById('page-title'),
  pageSubtitle: document.getElementById('page-subtitle'),
  serverModeIndicator: document.getElementById('server-mode-indicator'),
  btnToggleConnection: document.getElementById('btn-toggle-connection'),
  connectionStatusWidget: document.getElementById('connection-status-widget'),
  connectionStatusText: document.getElementById('connection-status-text'),

  // Views
  viewCampaignSetup: document.getElementById('view-campaign-setup'),
  viewDashboard: document.getElementById('view-dashboard'),
  viewInbox: document.getElementById('view-inbox'),
  viewFeedEngagement: document.getElementById('view-feed-engagement'),

  // Feed Agent Controls
  feedLimit: document.getElementById('feed-limit'),
  feedBatchLimit: document.getElementById('feed-batch-limit'),
  sarvamApiKey: document.getElementById('sarvam-api-key'),
  feedCommentTemplate: document.getElementById('feed-comment-template'),
  btnRunFeedAgent: document.getElementById('btn-run-feed-agent'),
  feedStatScanned: document.getElementById('feed-stat-scanned'),
  feedStatComments: document.getElementById('feed-stat-comments'),
  feedEngagementLogs: document.getElementById('feed-engagement-logs'),
  feedLogPlaceholder: document.getElementById('feed-log-placeholder'),

  // Auth Modal
  modalAuth: document.getElementById('modal-auth-overlay'),
  btnCloseAuth: document.getElementById('btn-close-auth'),
  btnCancelAuth: document.getElementById('btn-cancel-auth'),
  btnConnectAccount: document.getElementById('btn-connect-account'),
  btnConnectSimulation: document.getElementById('btn-connect-simulation'),
  btnTogglePassword: document.getElementById('btn-toggle-password-visibility'),
  authEmail: document.getElementById('auth-email'),
  authPassword: document.getElementById('auth-password'),
  authRegion: document.getElementById('auth-region'),
  auth2FaSection: document.getElementById('2fa-input-section'),
  auth2FaCode: document.getElementById('auth-2fa-code'),
  connectionConsole: document.getElementById('connection-console-log'),
  connectionConsoleText: document.getElementById('connection-console-text'),

  // Campaign Wizard Targets
  cardDefineCriteria: document.getElementById('card-define-criteria'),
  cardUploadCsv: document.getElementById('card-upload-csv'),
  cardSalesNavigator: document.getElementById('card-sales-navigator'),

  // Criteria Panels
  criteriaTabs: document.querySelectorAll('.criteria-tabs .tab-btn'),
  tabPanels: document.querySelectorAll('.criteria-tab-content .tab-panel'),

  // Tags Inputs
  countryTags: document.getElementById('country-tags'),
  inputCountry: document.getElementById('input-country'),
  cityTags: document.getElementById('city-tags'),
  inputCity: document.getElementById('input-city'),
  industryTags: document.getElementById('industry-tags'),
  inputIndustry: document.getElementById('input-industry'),
  titleTags: document.getElementById('title-tags'),
  inputTitle: document.getElementById('input-title'),
  inputKeywords: document.getElementById('input-keywords'),
  inputMessageTemplate: document.getElementById('input-message-template'),

  // Wizard Footer
  btnResetWizard: document.getElementById('btn-reset-wizard'),
  btnLaunchCampaign: document.getElementById('btn-launch-campaign'),

  // Dashboard Stats
  statConnections: document.getElementById('stat-connections-sent'),
  statMessages: document.getElementById('stat-messages-sent'),
  statReplies: document.getElementById('stat-positive-replies'),
  prospectsQueueList: document.getElementById('prospects-queue-list'),
  btnDownloadCsv: document.getElementById('btn-download-csv'),

  // Inbox Workspace
  searchInbox: document.getElementById('search-inbox-input'),
  filterTabs: document.querySelectorAll('.inbox-filters .filter-tab'),
  convoListContainer: document.getElementById('convo-list-container'),
  chatNoSelection: document.getElementById('chat-no-selection'),
  chatActiveWrapper: document.getElementById('chat-active-wrapper'),
  btnCloseChat: document.getElementById('btn-close-chat'),
  chatHeaderAvatar: document.getElementById('chat-header-avatar'),
  chatHeaderName: document.getElementById('chat-header-name'),
  chatHeaderTitle: document.getElementById('chat-header-title'),
  chatHeaderBadge: document.getElementById('chat-header-badge'),
  selectThreadSentiment: document.getElementById('select-thread-sentiment'),
  chatMsgHistory: document.getElementById('chat-msg-history'),
  chatInputReply: document.getElementById('chat-input-reply'),
  btnSendReply: document.getElementById('btn-send-reply'),
  unreadCount: document.getElementById('unread-count')
};

// ========================================================
// CORE NAVIGATION & ROUTER
// ========================================================
function navigateTo(viewId) {
  state.activeView = viewId;

  // Clear message polling if leaving inbox
  if (viewId !== 'view-inbox' && messagesPollInterval) {
    clearInterval(messagesPollInterval);
    messagesPollInterval = null;
  }

  // Update view visibility
  document.querySelectorAll('.page-view').forEach(view => view.classList.remove('active'));
  document.getElementById(viewId).classList.add('active');

  // Update Nav highlighting
  document.querySelectorAll('.sidebar-nav .nav-item').forEach(el => el.classList.remove('active'));

  if (viewId === 'view-campaign-setup' || viewId === 'view-dashboard') {
    elements.navDashboard.classList.add('active');
    if (viewId === 'view-dashboard') {
      elements.pageTitle.innerText = 'Campaign Live Tracker';
      elements.pageSubtitle.innerText = 'Real-time action console and invitation performance statistics.';
    } else {
      elements.pageTitle.innerText = 'Campaign Setup';
      elements.pageSubtitle.innerText = 'Configure your targeting criteria and sequence settings.';
    }
  } else if (viewId === 'view-inbox') {
    elements.navInbox.classList.add('active');
    elements.pageTitle.innerText = 'Inbox Workspace';
    elements.pageSubtitle.innerText = 'Engage with prospect replies directly within the platform.';
    loadInbox();
  } else if (viewId === 'view-feed-engagement') {
    elements.navFeed.classList.add('active');
    elements.pageTitle.innerText = 'Feed Engagement Agent';
    elements.pageSubtitle.innerText = 'Auto-engage with network updates by writing positive contextual comments.';
    renderFeedLogs();
  }

  saveCampaignState();
}

// ========================================================
// STATE PERSISTENCE HELPERS
// ========================================================
function saveCampaignState() {
  localStorage.setItem('linkedin_campaign_state', JSON.stringify({
    campaignRunning: state.campaignRunning,
    prospects: state.prospects,
    stats: state.stats,
    criteria: state.criteria,
    activeView: state.activeView,
    feedEngagement: state.feedEngagement
  }));
}

function loadCampaignState() {
  const saved = localStorage.getItem('linkedin_campaign_state');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      state.campaignRunning = parsed.campaignRunning || false;
      state.prospects = parsed.prospects || [];
      state.stats = parsed.stats || { connectionsSent: 0, messagesSent: 0, positiveReplies: 0 };
      state.criteria = parsed.criteria || state.criteria;
      state.activeView = parsed.activeView || 'view-campaign-setup';
      state.feedEngagement = parsed.feedEngagement || {
        running: false,
        logs: [],
        stats: { postsScanned: 0, commentsWritten: 0 }
      };
    } catch (e) {
      console.error('Error loading campaign state:', e);
    }
  }
}

// ========================================================
// INITIALIZATION
// ========================================================
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();

  // Load saved campaign state from localStorage if it exists
  loadCampaignState();

  renderAllTags();

  // Set default placeholder template
  elements.inputMessageTemplate.value = state.criteria.messageTemplate;
  elements.inputKeywords.value = state.criteria.keywords || '';

  // Check backend connection status
  checkConnectionStatus();
  startGlobalStatusPolling();

  // If campaign was running, resume it and navigate to dashboard!
  if (state.campaignRunning && state.prospects.length > 0) {
    navigateTo('view-dashboard');
    renderProspectsQueue();
    updateDashboardStats();
    executeCampaignSequence();
  } else {
    navigateTo(state.activeView || 'view-campaign-setup');
  }
});

// Event Listeners Linkages
function setupEventListeners() {
  // Navigation items
  elements.navDashboard.addEventListener('click', (e) => {
    e.preventDefault();
    if (state.campaignRunning) {
      navigateTo('view-dashboard');
    } else {
      navigateTo('view-campaign-setup');
    }
  });

  elements.navInbox.addEventListener('click', (e) => {
    e.preventDefault();
    navigateTo('view-inbox');
  });

  elements.navFeed.addEventListener('click', (e) => {
    e.preventDefault();
    navigateTo('view-feed-engagement');
  });

  elements.btnRunFeedAgent.addEventListener('click', () => {
    runFeedEngagementAgent();
  });

  // Toggle Connection Modal
  elements.btnToggleConnection.addEventListener('click', () => {
    if (state.isConnected) {
      disconnectSession();
    } else {
      openAuthModal();
    }
  });

  elements.btnCloseAuth.addEventListener('click', closeAuthModal);
  elements.btnCancelAuth.addEventListener('click', closeAuthModal);

  // Password Visibility Toggle
  elements.btnTogglePassword.addEventListener('click', () => {
    const type = elements.authPassword.type === 'password' ? 'text' : 'password';
    elements.authPassword.type = type;
  });

  // Auth Submission Buttons
  elements.btnConnectAccount.addEventListener('click', () => handleConnect(false));

  // Criteria Panel Tabs Switching
  elements.criteriaTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      elements.criteriaTabs.forEach(t => t.classList.remove('active'));
      elements.tabPanels.forEach(p => p.classList.remove('active'));

      tab.classList.add('active');
      const panelId = tab.dataset.tab;
      document.getElementById(panelId).classList.add('active');
      state.activeTab = panelId;
    });
  });

  // Add click handlers for suggestion tags
  document.querySelectorAll('.suggestions-list').forEach(list => {
    list.addEventListener('click', (e) => {
      if (e.target.classList.contains('suggestion-tag')) {
        const value = e.target.dataset.val;
        const listId = list.id;

        if (listId === 'country-suggestions') addTag('countries', value);
        if (listId === 'city-suggestions') addTag('cities', value);
        if (listId === 'industry-suggestions') addTag('industries', value);
        if (listId === 'title-suggestions') addTag('titles', value);
      }
    });
  });

  // Tag inputs keyboard triggers
  setupTagInput(elements.inputCountry, 'countries');
  setupTagInput(elements.inputCity, 'cities');
  setupTagInput(elements.inputIndustry, 'industries');
  setupTagInput(elements.inputTitle, 'titles');

  // Input changes
  elements.inputKeywords.addEventListener('input', (e) => {
    state.criteria.keywords = e.target.value;
    saveCampaignState();
  });
  elements.inputMessageTemplate.addEventListener('input', (e) => {
    state.criteria.messageTemplate = e.target.value;
    saveCampaignState();
  });

  // Setup Wizard reset
  elements.btnResetWizard.addEventListener('click', () => {
    state.criteria = {
      countries: [],
      cities: [],
      industries: [],
      titles: [],
      keywords: '',
      messageTemplate: "Hey {first_name}, I have been following you for a while, lets connect."
    };
    elements.inputKeywords.value = '';
    elements.inputMessageTemplate.value = state.criteria.messageTemplate;
    renderAllTags();
    saveCampaignState();
  });

  // Launch Campaign
  elements.btnLaunchCampaign.addEventListener('click', startCampaign);

  // Download CSV
  if (elements.btnDownloadCsv) {
    elements.btnDownloadCsv.addEventListener('click', downloadLeadsCSV);
  }

  // Inbox Filters
  elements.filterTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      elements.filterTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      renderInboxList(tab.dataset.filter);
    });
  });

  // Inbox thread click handler
  elements.convoListContainer.addEventListener('click', (e) => {
    const card = e.target.closest('.convo-card');
    if (card) {
      document.querySelectorAll('.convo-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      openConversation(card.dataset.id);
    }
  });

  // Send message from inbox
  elements.btnSendReply.addEventListener('click', sendReplyMessage);
  elements.chatInputReply.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendReplyMessage();
    }
  });

  elements.btnCloseChat.addEventListener('click', () => {
    elements.chatActiveWrapper.classList.add('hidden');
    elements.chatNoSelection.classList.remove('hidden');
    state.selectedConvoId = null;
    if (messagesPollInterval) {
      clearInterval(messagesPollInterval);
      messagesPollInterval = null;
    }
  });

  // Label thread changes
  elements.selectThreadSentiment.addEventListener('change', (e) => {
    if (!state.selectedConvoId) return;
    const value = e.target.value;
    updateThreadSentiment(state.selectedConvoId, value);
  });
}

// ========================================================
// TAG BADGES CONTROLLERS
// ========================================================
function setupTagInput(inputElement, stateKey) {
  inputElement.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && inputElement.value.trim() !== '') {
      e.preventDefault();
      addTag(stateKey, inputElement.value.trim());
      inputElement.value = '';
    }
  });
}

function addTag(key, val) {
  if (!state.criteria[key].includes(val)) {
    state.criteria[key].push(val);
    renderTags(key);
    saveCampaignState();
  }
}

function removeTag(key, val) {
  state.criteria[key] = state.criteria[key].filter(v => v !== val);
  renderTags(key);
  saveCampaignState();
}

function renderTags(key) {
  let wrapperId, inputId;
  if (key === 'countries') { wrapperId = 'country-tags'; }
  else if (key === 'cities') { wrapperId = 'city-tags'; }
  else if (key === 'industries') { wrapperId = 'industry-tags'; }
  else if (key === 'titles') { wrapperId = 'title-tags'; }

  const wrapper = document.getElementById(wrapperId);
  wrapper.innerHTML = '';

  state.criteria[key].forEach(val => {
    const badge = document.createElement('span');
    badge.className = 'tag-badge';
    badge.innerHTML = `${val}<span class="remove-tag" data-val="${val}">&times;</span>`;

    // Bind remove event
    badge.querySelector('.remove-tag').addEventListener('click', () => {
      removeTag(key, val);
    });

    wrapper.appendChild(badge);
  });
}

function renderAllTags() {
  renderTags('countries');
  renderTags('cities');
  renderTags('industries');
  renderTags('titles');
}

// ========================================================
// AUTHENTICATION MODAL LOGIC
// ========================================================
function openAuthModal() {
  elements.modalAuth.classList.remove('hidden');
  elements.authEmail.value = '';
  elements.authPassword.value = '';
  elements.auth2FaSection.classList.add('hidden');
  elements.connectionConsole.classList.add('hidden');
  elements.connectionConsoleText.innerHTML = '';
}

function closeAuthModal() {
  elements.modalAuth.classList.add('hidden');
}

function writeConsole(text, color = '#10b981') {
  elements.connectionConsole.classList.remove('hidden');
  const span = document.createElement('div');
  span.style.color = color;
  span.innerText = `[${new Date().toLocaleTimeString()}] ${text}`;
  elements.connectionConsoleText.appendChild(span);
  elements.connectionConsole.scrollTop = elements.connectionConsole.scrollHeight;
}

let statePollInterval = null;

function startStatePolling() {
  if (statePollInterval) clearInterval(statePollInterval);

  statePollInterval = setInterval(async () => {
    try {
      const response = await fetch(`${API_BASE}/connect-state`);
      const data = await response.json();

      if (data.status === 'connecting_captcha') {
        writeConsole('Security Check (CAPTCHA) detected! Please solve it inside the opened browser window...', '#f59e0b');
        elements.auth2FaSection.classList.add('hidden'); // Hide 2FA input while captcha is needed
      } else if (data.status === 'connecting_app_approval') {
        writeConsole('Push Notification / App Verification detected! Please tap "Yes, it is me" on your LinkedIn mobile app.', '#f59e0b');
        elements.auth2FaSection.classList.add('hidden');
      } else if (data.status === 'connecting_2fa') {
        if (elements.auth2FaSection.classList.contains('hidden')) {
          writeConsole('Two-Factor Authentication triggered! Please enter the code sent by LinkedIn.', '#f59e0b');
          elements.auth2FaSection.classList.remove('hidden');
          elements.auth2FaCode.focus();
        }
      } else if (data.status === 'connected') {
        clearInterval(statePollInterval);
        setConnectedState();
        writeConsole('Connection successfully authenticated!', '#10b981');
        setTimeout(closeAuthModal, 1500);
        if (state.activeView === 'view-inbox') {
          loadInbox();
        }
      } else if (data.status === 'error') {
        clearInterval(statePollInterval);
        writeConsole(`Connection failed: ${data.error}`, '#ef4444');
      }
    } catch (e) {
      console.error('State polling error:', e);
    }
  }, 2000);
}

// Connect Account Handler
async function handleConnect() {
  // If 2FA input is visible, we are submitting code
  if (!elements.auth2FaSection.classList.contains('hidden')) {
    submit2FACode();
    return;
  }

  const email = elements.authEmail.value.trim();
  const password = elements.authPassword.value;

  if (!email || !password) {
    alert('Please enter your LinkedIn Email and Password.');
    return;
  }

  const headless = false;

  writeConsole('Connecting to local Playwright service...');
  writeConsole(headless ? 'Launching headless browser instance...' : 'Launching headful browser instance...');

  try {
    const response = await fetch(`${API_BASE}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, headless })
    });

    const data = await response.json();
    console.log('Connect response:', data);

    if (data.status === 'started') {
      startStatePolling();
    } else {
      writeConsole(`Login failed to start: ${data.error || 'Unknown error'}`, '#ef4444');
    }
  } catch (error) {
    writeConsole(`Error: Unable to connect. Ensure server.js is running.`, '#ef4444');
    console.error(error);
  }
}

// Submit 2FA Code
async function submit2FACode() {
  const code = elements.auth2FaCode.value.trim();
  if (!code) {
    alert('Please enter the 2FA code.');
    return;
  }

  writeConsole(`Submitting pin code: ${code}...`);

  try {
    const response = await fetch(`${API_BASE}/submit-2fa`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });

    const data = await response.json();
    if (data.status === 'verifying') {
      startStatePolling();
    } else {
      writeConsole(`2FA error: ${data.error || 'Unknown error'}`, '#ef4444');
    }
  } catch (error) {
    writeConsole('Error verifying code with backend.', '#ef4444');
    console.error(error);
  }
}

async function checkConnectionStatus() {
  try {
    const response = await fetch(`${API_BASE}/status`);
    const data = await response.json();
    if (data.status === 'success' && data.connected) {
      setConnectedState();
    } else {
      setDisconnectedState();
    }
  } catch (err) {
    console.error('Error checking connection status:', err);
    setDisconnectedState();
  }
}

function setConnectedState() {
  state.isConnected = true;
  state.mode = 'REAL';

  // Update Status UI Widgets
  elements.btnToggleConnection.innerText = 'Disconnect';
  elements.btnToggleConnection.className = 'btn btn-secondary';

  elements.connectionStatusWidget.querySelector('.status-indicator').className = 'status-indicator status-connected';
  elements.connectionStatusText.innerText = 'Connected';

  elements.serverModeIndicator.innerText = 'Live ';
  elements.serverModeIndicator.className = 'mode-badge badge-real';
}

function setDisconnectedState() {
  state.isConnected = false;
  state.mode = 'REAL';
  elements.btnToggleConnection.innerText = 'Connect Account';
  elements.btnToggleConnection.className = 'btn btn-primary';

  elements.connectionStatusWidget.querySelector('.status-indicator').className = 'status-indicator status-disconnected';
  elements.connectionStatusText.innerText = 'Disconnected';
  elements.serverModeIndicator.innerText = 'Disconnected';
  elements.serverModeIndicator.className = 'mode-badge badge-simulation';
}

async function disconnectSession() {
  try {
    await fetch(`${API_BASE}/disconnect`, { method: 'POST' });
  } catch (e) {
    console.error('Disconnect API error:', e);
  }
  setDisconnectedState();
}

// ========================================================
// CAMPAIGN SIMULATION & OUTREACH LOGIC
// ========================================================
async function startCampaign() {
  // Validate criteria
  if (state.criteria.countries.length === 0 && state.criteria.titles.length === 0) {
    alert('Please specify at least one Country or Job Title in the criteria tabs.');
    return;
  }

  navigateTo('view-dashboard');
  state.campaignRunning = true;
  elements.prospectsQueueList.innerHTML = '<div class="empty-queue-message"><p>Scanning LinkedIn profiles matching criteria...</p></div>';

  // Set header date
  document.getElementById('lbl-campaign-date').innerText = new Date().toLocaleDateString();

  // Reset counters
  state.stats = { connectionsSent: 0, messagesSent: 0, positiveReplies: 0 };
  updateDashboardStats();
  saveCampaignState();

  try {
    writeConsole('Sending search configuration query to backend...', '#3b82f6');
    const response = await fetch(`${API_BASE}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        keyword: state.criteria.titles.join(' ') + ' ' + state.criteria.keywords,
        countries: state.criteria.countries,
        cities: state.criteria.cities
      })
    });

    const data = await response.json();
    if (data.status === 'success') {
      state.prospects = data.prospects.map(p => ({ ...p, status: 'queued' }));
      saveCampaignState();
      renderProspectsQueue();
      executeCampaignSequence();
    } else {
      alert(`Search failed: ${data.error}`);
      state.campaignRunning = false;
      saveCampaignState();
      navigateTo('view-campaign-setup');
    }
  } catch (err) {
    console.error('Launch campaign error:', err);
    alert('Could not start campaign. Make sure backend is running.');
    state.campaignRunning = false;
    saveCampaignState();
    navigateTo('view-campaign-setup');
  }
}

function updateDashboardStats() {
  elements.statConnections.innerText = state.stats.connectionsSent;
  elements.statMessages.innerText = state.stats.messagesSent;
  elements.statReplies.innerText = state.stats.positiveReplies;
}

function renderProspectsQueue() {
  if (state.prospects.length === 0) {
    elements.prospectsQueueList.innerHTML = '<div class="empty-queue-message"><p>No prospects found.</p></div>';
    return;
  }

  elements.prospectsQueueList.innerHTML = '';
  state.prospects.forEach(p => {
    const card = document.createElement('div');
    card.className = 'prospect-log-card';

    // Get initials for avatar
    const initials = p.name.split(' ').map(n => n[0]).join('').substring(0, 2);

    let badgeClass = 'status-badge-queued';
    if (p.status === 'processing') badgeClass = 'status-badge-running';
    if (p.status === 'completed') badgeClass = 'status-badge-completed';
    if (p.status === 'failed') badgeClass = 'status-badge-failed';
    if (p.status === 'already sent') badgeClass = 'status-badge-skipped';

    card.innerHTML = `
      <div class="prospect-left">
        <div class="prospect-avatar">${initials}</div>
        <div class="prospect-details">
          <h5>${p.name}</h5>
          <p>${p.title} • ${p.location}</p>
        </div>
      </div>
      <div class="prospect-status ${badgeClass}">${p.status}</div>
    `;
    elements.prospectsQueueList.appendChild(card);
  });
}

// Iterate through queue and trigger connection requests
function executeCampaignSequence() {
  let index = state.prospects.findIndex(p => p.status === 'queued' || p.status === 'processing');
  if (index === -1) index = 0;

  if (state.campaignInterval) clearInterval(state.campaignInterval);

  const processNext = async () => {
    if (index >= state.prospects.length) {
      clearInterval(state.campaignInterval);
      state.campaignRunning = false;
      saveCampaignState();
      return;
    }

    const prospect = state.prospects[index];
    prospect.status = 'processing';
    saveCampaignState();
    renderProspectsQueue();

    try {
      // Build personalized note message
      const note = state.criteria.messageTemplate
        .replace('{first_name}', prospect.name.split(' ')[0])
        .replace('{company}', prospect.title.split(' at ')[1] || 'your company');

      // Post API connection request
      const response = await fetch(`${API_BASE}/connect-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileUrl: prospect.profileUrl,
          note: note,
          prospectId: prospect.id,
          name: prospect.name
        })
      });

      const data = await response.json();
      if (data.status === 'success') {
        prospect.status = 'completed';
        state.stats.connectionsSent++;
        state.stats.messagesSent++; // Sent note counting as message
      } else {
        if (data.status === 'already_pending' || (data.error && data.error.includes('already pending'))) {
          prospect.status = 'already sent';
        } else if (data.error && (data.error.includes('limit reached') || data.error.includes('limit exceeded'))) {
          prospect.status = 'failed';
          clearInterval(state.campaignInterval);
          state.campaignRunning = false;
          updateDashboardStats();
          saveCampaignState();
          renderProspectsQueue();
          alert(`Outreach campaign stopped: ${data.error}`);
          return;
        } else {
          prospect.status = 'failed';
        }
      }
    } catch (e) {
      console.error(e);
      prospect.status = 'failed';
    }

    updateDashboardStats();
    saveCampaignState();
    renderProspectsQueue();
    index++;
  };

  // Process first immediately
  processNext();

  // Set interval to send invite requests every 8 seconds (fast for visual simulation, normally minutes)
  state.campaignInterval = setInterval(processNext, 8000);

  // Poll for connection acceptances every 15 seconds to send automated follow-up message
  if (state.campaignCheckInterval) clearInterval(state.campaignCheckInterval);
  state.campaignCheckInterval = setInterval(pollCampaignAcceptances, 15000);
}

async function pollCampaignAcceptances() {
  if (!state.campaignRunning) {
    if (state.campaignCheckInterval) clearInterval(state.campaignCheckInterval);
    return;
  }
  if (!state.isConnected) return;
  try {
    const response = await fetch(`${API_BASE}/campaign/check`);
    const data = await response.json();
    if (data.status === 'success' && data.newlyConnected && data.newlyConnected.length > 0) {
      writeConsole(`Auto-Messaging: ${data.newlyConnected.join(', ')} has accepted connections! Sent follow-up messages.`, '#10b981');
      state.stats.messagesSent += data.newlyConnected.length;
      state.stats.positiveReplies += data.newlyConnected.length; // Count accepted as positive interactions
      updateDashboardStats();
    }
  } catch (err) {
    console.error('Error polling campaign acceptances:', err);
  }
}

// Download Campaign Leads in CSV format
function downloadLeadsCSV() {
  if (!state.prospects || state.prospects.length === 0) {
    alert("No leads found in the activity log to download.");
    return;
  }

  const headers = ["Name", "Title", "Location", "Profile URL", "Status"];

  // Escape values for CSV compatibility
  const escapeField = (val) => {
    if (val === undefined || val === null) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvRows = [
    headers.map(escapeField).join(','),
    ...state.prospects.map(p => [
      p.name,
      p.title,
      p.location,
      p.profileUrl,
      p.status
    ].map(escapeField).join(','))
  ];

  const csvContent = csvRows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.setAttribute("href", url);
  link.setAttribute("download", `linkedin_leads_${new Date().toISOString().slice(0, 10)}.csv`);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// ========================================================
// INBOX WORKSPACE LOGIC
// ========================================================
async function loadInbox() {
  if (!state.isConnected) {
    elements.convoListContainer.innerHTML = `
      <div style="padding: 32px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
        Connect your LinkedIn account to view your inbox.
      </div>
    `;
    elements.chatNoSelection.innerHTML = `
      <div class="placeholder-icon">
        <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
      </div>
      <h3>Account Disconnected</h3>
      <p>Connect your LinkedIn account from the top right button to view your conversations.</p>
    `;
    state.conversations = [];
    updateUnreadBadge();
    return;
  }

  try {
    // Show spinner loader while fetching contacts
    elements.convoListContainer.innerHTML = `
      <div style="padding: 32px 16px; text-align: center; color: var(--text-muted); font-size: 13px;">
        <span class="loader-spinner"></span> Loading conversations...
      </div>
    `;

    const response = await fetch(`${API_BASE}/inbox`);
    const data = await response.json();

    if (data.status === 'success') {
      state.conversations = data.conversations;
      renderInboxList('All');
      updateUnreadBadge();

      // Automatically open the first conversation if none is selected
      if (state.conversations.length > 0 && !state.selectedConvoId) {
        openConversation(state.conversations[0].id);
      }
    }
  } catch (err) {
    console.error('Load inbox error:', err);
    elements.convoListContainer.innerHTML = '<div style="padding:20px; text-align:center; color:var(--color-danger); font-size:12px;">Error loading inbox.</div>';
  }
}

function renderInboxList(filter = 'All') {
  elements.convoListContainer.innerHTML = '';

  let filtered = [...state.conversations];
  if (filter !== 'All') {
    filtered = filtered.filter(c => c.status === filter);
  }

  if (filtered.length === 0) {
    elements.convoListContainer.innerHTML = '<div style="padding:20px; text-align:center; color:var(--text-muted); font-size:12px;">No conversations found.</div>';
    return;
  }

  filtered.forEach(c => {
    const card = document.createElement('div');
    card.className = `convo-card ${state.selectedConvoId === c.id ? 'active' : ''}`;
    card.dataset.id = c.id;

    const initials = c.name.split(' ').map(n => n[0]).join('').substring(0, 2);

    card.innerHTML = `
      <div class="convo-avatar">${initials}</div>
      <div class="convo-info">
        <div class="convo-header">
          <span class="convo-name">${c.name}</span>
          <span class="convo-time">${c.timeStamp}</span>
        </div>
        <span class="convo-preview">${c.lastMessage}</span>
      </div>
    `;
    elements.convoListContainer.appendChild(card);
  });
}

function updateUnreadBadge() {
  // Count items with status Positive as unread mockup indicators
  const count = state.conversations.filter(c => c.status === 'Positive').length;
  if (count > 0) {
    elements.unreadCount.innerText = count;
    elements.unreadCount.classList.remove('hidden');
  } else {
    elements.unreadCount.classList.add('hidden');
  }
}

// Open Conversation Thread
async function fetchMessages(convoId) {
  try {
    const convo = state.conversations.find(c => c.id === convoId);
    const contactName = convo ? convo.name : '';
    const response = await fetch(`${API_BASE}/inbox/${convoId}/messages?contactName=${encodeURIComponent(contactName)}`);
    const data = await response.json();

    if (data.status === 'success' && state.selectedConvoId === convoId) {
      state.activeMessages = data.messages;
      renderMessages(data.messages);
    }
  } catch (err) {
    console.error('Fetch messages error:', err);
  }
}

// Open Conversation Thread
async function openConversation(convoId) {
  state.selectedConvoId = convoId;

  elements.chatNoSelection.classList.add('hidden');
  elements.chatActiveWrapper.classList.remove('hidden');
  elements.chatMsgHistory.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">Loading messages...</div>';

  if (messagesPollInterval) {
    clearInterval(messagesPollInterval);
    messagesPollInterval = null;
  }

  const convo = state.conversations.find(c => c.id === convoId);
  if (convo) {
    elements.chatHeaderName.innerText = convo.name;
    // Set mock titles based on search profiles
    const profile = MOCK_PROSPECTS.find(p => p.name === convo.name) || { title: 'LinkedIn Connection' };
    elements.chatHeaderTitle.innerText = profile.title;
    elements.chatHeaderAvatar.innerText = convo.name.split(' ').map(n => n[0]).join('').substring(0, 2);

    elements.chatHeaderBadge.innerText = convo.status;
    elements.chatHeaderBadge.className = `badge ${convo.status === 'Positive' ? 'badge-success' : 'badge-secondary'}`;
    elements.selectThreadSentiment.value = convo.status;
  }

  await fetchMessages(convoId);

  // Set up 5s live polling loop
  messagesPollInterval = setInterval(async () => {
    if (state.selectedConvoId === convoId && state.activeView === 'view-inbox') {
      await fetchMessages(convoId);
    } else {
      clearInterval(messagesPollInterval);
      messagesPollInterval = null;
    }
  }, 5000);
}

function renderMessages(messages) {
  elements.chatMsgHistory.innerHTML = '';

  const pending = state.pendingMessages[state.selectedConvoId] || [];

  // Deduplicate: filter out pending messages once they appear in the confirmed list
  const remainingPending = pending.filter(p =>
    !messages.some(m => m.text.trim() === p.text.trim() && m.isOutgoing)
  );
  state.pendingMessages[state.selectedConvoId] = remainingPending;

  const allMessages = [...messages, ...remainingPending];

  if (allMessages.length === 0) {
    elements.chatMsgHistory.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">No messages in thread.</div>';
    return;
  }

  allMessages.forEach(msg => {
    const group = document.createElement('div');
    group.className = `msg-bubble-group ${msg.isOutgoing ? 'outgoing' : 'incoming'} ${msg.isPending ? 'pending' : ''}`;

    group.innerHTML = `
      <div class="msg-bubble">${msg.text}</div>
      <span class="msg-timestamp">${msg.time} ${msg.isPending ? '(Sending...)' : ''}</span>
    `;
    elements.chatMsgHistory.appendChild(group);
  });

  // Scroll to bottom of history
  elements.chatMsgHistory.scrollTop = elements.chatMsgHistory.scrollHeight;
}

// Send Message Reply
async function sendReplyMessage() {
  if (!state.selectedConvoId) return;
  const replyText = elements.chatInputReply.value.trim();
  if (!replyText) return;

  elements.chatInputReply.value = '';

  // Add to pending messages list
  if (!state.pendingMessages[state.selectedConvoId]) {
    state.pendingMessages[state.selectedConvoId] = [];
  }
  const tempMsg = {
    text: replyText,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    isOutgoing: true,
    isPending: true
  };
  state.pendingMessages[state.selectedConvoId].push(tempMsg);

  // Render immediately with optimistic bubble
  renderMessages(state.activeMessages);

  // Update sidebar preview
  const convo = state.conversations.find(c => c.id === state.selectedConvoId);
  if (convo) {
    convo.lastMessage = replyText;
    convo.timeStamp = 'Just now';
    renderInboxList('All');
  }

  try {
    const response = await fetch(`${API_BASE}/inbox/${state.selectedConvoId}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: replyText })
    });

    const data = await response.json();
    if (data.status === 'success') {
      // Trigger instant message fetch
      await fetchMessages(state.selectedConvoId);

      // If in simulation mode, load simulated replies on timeout
      if (state.mode === 'SIMULATE') {
        setTimeout(async () => {
          if (state.selectedConvoId === convo.id) {
            await fetchMessages(convo.id);
          }
          loadInbox();
        }, 5000);
      }
    }
  } catch (err) {
    console.error('Send reply error:', err);
    alert('Failed to deliver reply.');
  }
}

// Update Thread Sentiment Tag
async function updateThreadSentiment(convoId, sentiment) {
  const convo = state.conversations.find(c => c.id === convoId);
  if (convo) {
    convo.status = sentiment;
    elements.chatHeaderBadge.innerText = sentiment;
    elements.chatHeaderBadge.className = `badge ${sentiment === 'Positive' ? 'badge-success' : 'badge-secondary'}`;
    renderInboxList(document.querySelector('.inbox-filters .filter-tab.active').dataset.filter);
    updateUnreadBadge();
  }
}

// Setup Mock Profiles references
const MOCK_PROSPECTS = [
  { id: 'raj-kori', name: 'Raj Kori', title: 'Founder & CEO at Thats My Job', location: 'Mumbai, India' },
  { id: 'sarah-chen', name: 'Sarah Chen', title: 'VP of Engineering at CloudScale', location: 'San Francisco, CA' },
  { id: 'david-miller', name: 'David Miller', title: 'Head of Growth at FinTech Hub', location: 'London, UK' },
  { id: 'emily-watson', name: 'Emily Watson', title: 'CTO at HealthTech AI', location: 'Toronto, Canada' },
  { id: 'alex-rodriguez', name: 'Alex Rodriguez', title: 'Co-Founder & COO at Propel', location: 'Austin, TX' },
  { id: 'julia-kim', name: 'Julia Kim', title: 'Product Partner at Venture Studio', location: 'New York, NY' }
];

// ========================================================
// FEED ENGAGEMENT AGENT FUNCTIONS
// ========================================================
function startGlobalStatusPolling() {
  if (globalStatusPollInterval) clearInterval(globalStatusPollInterval);
  globalStatusPollInterval = setInterval(async () => {
    try {
      const response = await fetch(`${API_BASE}/status`);
      const data = await response.json();

      if (data.status === 'success') {
        state.isConnected = !!data.connected;
        if (state.isConnected) {
          setConnectedState();
        } else {
          setDisconnectedState();
        }

        if (data.feedEngagement) {
          state.feedEngagement.running = data.feedEngagement.running;
          state.feedEngagement.logs = data.feedEngagement.logs;
          state.feedEngagement.stats = data.feedEngagement.stats;

          if (state.activeView === 'view-feed-engagement') {
            renderFeedLogs();
          }

          if (elements.btnRunFeedAgent) {
            if (state.feedEngagement.running) {
              elements.btnRunFeedAgent.innerText = 'Stop Feed Agent';
              elements.btnRunFeedAgent.className = 'btn btn-danger w-full';
            } else {
              elements.btnRunFeedAgent.innerText = 'Run Feed Engagement Agent';
              elements.btnRunFeedAgent.className = 'btn btn-primary w-full';
            }
          }
        }
      }
    } catch (e) {
      console.error('Status polling error:', e);
    }
  }, 2500);
}

function renderFeedLogs() {
  const container = elements.feedEngagementLogs;
  if (!container) return;

  // Update Stats UI
  if (elements.feedStatScanned) {
    elements.feedStatScanned.innerText = state.feedEngagement.stats.postsScanned;
  }
  if (elements.feedStatComments) {
    elements.feedStatComments.innerText = state.feedEngagement.stats.commentsWritten;
  }

  // Restore input fields from saved config
  if (elements.feedLimit && state.feedEngagement.limit && !elements.feedLimit.matches(':focus')) {
    elements.feedLimit.value = state.feedEngagement.limit;
  }
  if (elements.feedBatchLimit && state.feedEngagement.batchLimit && !elements.feedBatchLimit.matches(':focus')) {
    elements.feedBatchLimit.value = state.feedEngagement.batchLimit;
  }
  if (elements.sarvamApiKey && state.feedEngagement.sarvamApiKey && !elements.sarvamApiKey.matches(':focus')) {
    elements.sarvamApiKey.value = state.feedEngagement.sarvamApiKey;
  }
  if (elements.feedCommentTemplate && state.feedEngagement.template && !elements.feedCommentTemplate.matches(':focus')) {
    elements.feedCommentTemplate.value = state.feedEngagement.template;
  }

  const logs = state.feedEngagement.logs || [];
  if (logs.length === 0) {
    container.innerHTML = `
      <div class="text-center py-8 text-gray-500" id="feed-log-placeholder">
        No activity logged yet. Start the agent to see live comments.
      </div>
    `;
    return;
  }

  container.innerHTML = logs.map(log => `
    <div class="feed-log-card" style="margin-bottom: 12px;">
      <div class="feed-log-header">
        <span class="feed-log-author">${escapeHTML(log.author)}</span>
        <span class="feed-log-time">${escapeHTML(log.timestamp)}</span>
      </div>
      <div class="feed-log-text">"${escapeHTML(log.postText)}"</div>
      <div class="feed-log-comment">💬 comment left: "${escapeHTML(log.comment)}"</div>
    </div>
  `).join('');
}

function escapeHTML(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function runFeedEngagementAgent() {
  if (state.feedEngagement.running) {
    // If it's already running, stop it
    state.feedEngagement.running = false;
    elements.btnRunFeedAgent.innerText = 'Run Feed Engagement Agent';
    elements.btnRunFeedAgent.className = 'btn btn-primary w-full';
    return;
  }

  const limit = parseInt(elements.feedLimit.value) || 10;
  const batchLimit = parseInt(elements.feedBatchLimit ? elements.feedBatchLimit.value : 20) || 20;
  const sarvamApiKey = elements.sarvamApiKey ? elements.sarvamApiKey.value.trim() : '';
  const commentTemplate = elements.feedCommentTemplate.value;

  // Persist configs
  state.feedEngagement.limit = limit;
  state.feedEngagement.batchLimit = batchLimit;
  state.feedEngagement.sarvamApiKey = sarvamApiKey;
  state.feedEngagement.template = commentTemplate;
  saveCampaignState();

  elements.btnRunFeedAgent.innerText = 'Stop Feed Agent';
  elements.btnRunFeedAgent.className = 'btn btn-danger w-full';

  // Clear old logs on start
  state.feedEngagement.logs = [];
  state.feedEngagement.stats = { postsScanned: 0, commentsWritten: 0 };
  state.feedEngagement.running = true;
  renderFeedLogs();

  try {
    const response = await fetch(`${API_BASE}/feed/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        limit,
        batchLimit,
        sarvamApiKey,
        commentTemplate
      })
    });

    const data = await response.json();
    if (data.error) {
      alert(`Error starting agent: ${data.error}`);
      state.feedEngagement.running = false;
      renderFeedLogs();
      elements.btnRunFeedAgent.innerText = 'Run Feed Engagement Agent';
      elements.btnRunFeedAgent.className = 'btn btn-primary w-full';
      return;
    }
  } catch (err) {
    alert(`Failed to start feed agent: ${err.message}`);
    state.feedEngagement.running = false;
    renderFeedLogs();
    elements.btnRunFeedAgent.innerText = 'Run Feed Engagement Agent';
    elements.btnRunFeedAgent.className = 'btn btn-primary w-full';
  }
}
