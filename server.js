import express from 'express';
import cors from 'cors';
import fs from 'fs';
import { LinkedInAutomation } from './automation.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Main automation runner state
let automationInstance = null;
let mode = 'REAL';

let campaignLeads = [];
const LEADS_FILE = './campaign_leads.json';

function loadLeads() {
  if (fs.existsSync(LEADS_FILE)) {
    try {
      campaignLeads = JSON.parse(fs.readFileSync(LEADS_FILE, 'utf8'));
    } catch (e) {
      campaignLeads = [];
    }
  } else {
    campaignLeads = [];
  }
}

function saveLeads() {
  fs.writeFileSync(LEADS_FILE, JSON.stringify(campaignLeads, null, 2), 'utf8');
}

// Initial load
loadLeads();

// Mock Database for Simulation mode
const MOCK_PROSPECTS = [
  { id: 'raj-kori', name: 'Raj Kori', title: 'Founder & CEO at Thats My Job', location: 'Mumbai, India', profileUrl: 'https://www.linkedin.com/in/raj-kori' },
  { id: 'sarah-chen', name: 'Sarah Chen', title: 'VP of Engineering at CloudScale', location: 'San Francisco, CA', profileUrl: 'https://www.linkedin.com/in/sarah-chen' },
  { id: 'david-miller', name: 'David Miller', title: 'Head of Growth at FinTech Hub', location: 'London, UK', profileUrl: 'https://www.linkedin.com/in/david-miller' },
  { id: 'emily-watson', name: 'Emily Watson', title: 'CTO at HealthTech AI', location: 'Toronto, Canada', profileUrl: 'https://www.linkedin.com/in/emily-watson' },
  { id: 'alex-rodriguez', name: 'Alex Rodriguez', title: 'Co-Founder & COO at Propel', location: 'Austin, TX', profileUrl: 'https://www.linkedin.com/in/alex-rodriguez' },
  { id: 'julia-kim', name: 'Julia Kim', title: 'Product Partner at Venture Studio', location: 'New York, NY', profileUrl: 'https://www.linkedin.com/in/julia-kim' }
];

let mockInbox = [
  {
    id: 'raj-kori',
    name: 'Raj Kori',
    lastMessage: 'Can u tell me more how excalty this works?',
    avatarUrl: '',
    timeStamp: 'Jul 27, 4:15 PM',
    messages: [
      { sender: 'You', text: 'Hey Raj, most founders I speak with are either paying a full-time person for Linkedin outreach or doing it themselves. We automate it at a fraction of that cost - zero setup, no time needed from your end. Worth a quick 10-minute call?', time: 'Jul 26, 5:44 PM', isOutgoing: true },
      { sender: 'Raj Kori', text: 'Can u tell me more how excalty this works?', time: 'Jul 27, 4:15 PM', isOutgoing: false }
    ],
    status: 'Positive'
  },
  {
    id: 'sarah-chen',
    name: 'Sarah Chen',
    lastMessage: 'Let\'s schedule a call for next Tuesday!',
    avatarUrl: '',
    timeStamp: 'Jul 28, 9:30 AM',
    messages: [
      { sender: 'You', text: 'Hi Sarah,  noticed you are scaling the tech team at CloudScale. Are you guys currently using automated pipelines for sourcing engineers?', time: 'Jul 27, 10:15 AM', isOutgoing: true },
      { sender: 'Sarah Chen', text: 'Hey! Yes we are, but we are open to exploring better options.', time: 'Jul 27, 11:30 AM', isOutgoing: false },
      { sender: 'You', text: 'Great, we can show you a quick demo. How does next Tuesday look?', time: 'Jul 27, 11:45 AM', isOutgoing: true },
      { sender: 'Sarah Chen', text: 'Let\'s schedule a call for next Tuesday!', time: 'Jul 28, 9:30 AM', isOutgoing: false }
    ],
    status: 'Positive'
  },
  {
    id: 'david-miller',
    name: 'David Miller',
    lastMessage: 'Not interested at this moment, thanks.',
    avatarUrl: '',
    timeStamp: 'Jul 25, 2:10 PM',
    messages: [
      { sender: 'You', text: 'Hey David, how are you handling fintech lead acquisition?', time: 'Jul 24, 3:00 PM', isOutgoing: true },
      { sender: 'David Miller', text: 'Not interested at this moment, thanks.', time: 'Jul 25, 2:10 PM', isOutgoing: false }
    ],
    status: 'Neutral'
  }
];

// Helper to make automated mock responses after user replies
const simulateReplyDelay = (convoId, userMessageText) => {
  setTimeout(() => {
    const convo = mockInbox.find(c => c.id === convoId);
    if (!convo) return;

    let replyText = 'Thanks for your reply! Let me sync with my team and get back to you.';

    const textLower = userMessageText.toLowerCase();
    if (convoId === 'raj-kori') {
      if (textLower.includes('how') || textLower.includes('work') || textLower.includes('explain')) {
        replyText = 'Ah got it! So this runs entirely on cloud browser profiles? I would love to see a live demo of the dashboard. Can we hop on a Zoom tomorrow at 3 PM?';
        convo.status = 'Positive';
      } else if (textLower.includes('call') || textLower.includes('zoom') || textLower.includes('meet')) {
        replyText = 'Tomorrow works best for me! Please send over a calendar invite.';
        convo.status = 'Positive';
      }
    } else if (convoId === 'sarah-chen') {
      if (textLower.includes('link') || textLower.includes('calendar') || textLower.includes('calendly')) {
        replyText = 'Awesome, calendar invite received! Looking forward to it.';
      }
    }

    const newReply = {
      sender: convo.name,
      text: replyText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isOutgoing: false
    };

    convo.messages.push(newReply);
    convo.lastMessage = replyText;
    convo.timeStamp = 'Just now';
    console.log(`[Simulation Engine] Sent mock reply to ${convo.name}: "${replyText}"`);
  }, 4000);
};

let connectionState = 'idle'; // 'idle', 'connecting', 'connecting_captcha', 'connecting_2fa', 'verifying_2fa', 'connected', 'error'
let connectionError = '';

// API Endpoint to get connect state
app.get('/api/connect-state', (req, res) => {
  res.json({ status: connectionState, error: connectionError });
});

// API Endpoint to Connect Account
app.post('/api/connect', async (req, res) => {
  const { email, password, headless } = req.body;

  if (email === 'simulate' || email === 'simulate@example.com') {
    mode = 'SIMULATE';
    connectionState = 'connected';
    console.log('Switched to SIMULATION mode via developer backdoor.');
    return res.json({ status: 'started' });
  }

  mode = 'REAL';
  console.log(`Attempting real LinkedIn login for: ${email}`);

  if (!automationInstance) {
    automationInstance = new LinkedInAutomation();
  }

  connectionState = 'connecting';
  connectionError = '';

  // Return immediately so the client can start polling
  res.json({ status: 'started' });

  // Run login process in the background
  (async () => {
    try {
      const result = await automationInstance.login(
        email,
        password,
        () => {
          console.log('[Connection State] 2FA required');
          connectionState = 'connecting_2fa';
        },
        () => {
          console.log('[Connection State] CAPTCHA checkpoint required');
          connectionState = 'connecting_captcha';
        },
        headless,
        () => {
          console.log('[Connection State] Mobile app approval required');
          connectionState = 'connecting_app_approval';
        }
      );

      if (result === true) {
        connectionState = 'connected';
      }
    } catch (error) {
      console.error('Error during login:', error.message);
      connectionState = 'error';
      connectionError = error.message;
    }
  })();
});

// API Endpoint to Submit 2FA Code
app.post('/api/submit-2fa', async (req, res) => {
  const { code } = req.body;
  console.log(`Received 2FA code from frontend: ${code}`);

  if (!automationInstance || !automationInstance.active2FACallback) {
    return res.status(400).json({ error: 'No active 2FA flow found.' });
  }

  connectionState = 'verifying_2fa';
  res.json({ status: 'verifying' }); // Return immediately

  (async () => {
    try {
      await automationInstance.active2FACallback(code);
      connectionState = 'connected';
    } catch (error) {
      console.error('Error verifying 2FA:', error.message);
      connectionState = 'error';
      connectionError = error.message;
    }
  })();
});

// API Endpoint to Search Prospects
app.post('/api/search', async (req, res) => {
  const { keyword, countries, cities } = req.body;
  console.log(`Search Request - Keywords: ${keyword}, Countries: ${countries}, Cities: ${cities}`);

  if (mode === 'SIMULATE') {
    // Return mock prospects, filtering loosely by location if specified
    let filtered = [...MOCK_PROSPECTS];
    if (countries && countries.length > 0) {
      const lowerCountries = countries.map(c => c.toLowerCase());
      filtered = filtered.filter(p =>
        lowerCountries.some(lc => p.location.toLowerCase().includes(lc))
      );
    }
    // Fallback to general prospects if filtering yields nothing
    if (filtered.length === 0) filtered = [...MOCK_PROSPECTS];

    // Simulate slight network delay
    await new Promise(resolve => setTimeout(resolve, 1500));
    return res.json({ status: 'success', mode: 'SIMULATE', prospects: filtered });
  }

  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  try {
    const results = await automationInstance.search(keyword, countries, cities, 10);
    res.json({ status: 'success', mode: 'REAL', prospects: results });
  } catch (error) {
    console.error('Error during search:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// API Endpoint to Send Connection Request
app.post('/api/connect-request', async (req, res) => {
  const { profileUrl, note, prospectId } = req.body;
  console.log(`Connection Request - Profile: ${profileUrl}, Note: "${note}"`);

  if (mode === 'SIMULATE') {
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Add dynamically to simulated inbox if connection succeeds to simulate acceptance flow
    if (prospectId) {
      const existing = mockInbox.find(c => c.id === prospectId);
      if (!existing) {
        const prospect = MOCK_PROSPECTS.find(p => p.id === prospectId);
        if (prospect) {
          mockInbox.unshift({
            id: prospect.id,
            name: prospect.name,
            lastMessage: 'Connected! Send a message to start conversation.',
            avatarUrl: '',
            timeStamp: 'Just now',
            messages: [
              { sender: 'You', text: note || 'Hi, I would like to connect with you.', time: 'Just now', isOutgoing: true }
            ],
            status: 'Neutral'
          });
        }
      }
    }

    return res.json({ status: 'success', mode: 'SIMULATE' });
  }

  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  try {
    await automationInstance.sendConnectionRequest(profileUrl, note);

    // Save to campaign leads cache
    loadLeads();
    const name = req.body.name || 'Prospect';
    const existing = campaignLeads.find(l => l.profileUrl === profileUrl);
    if (!existing) {
      campaignLeads.push({
        id: prospectId || profileUrl.split('/in/')[1]?.replace('/', '') || 'unknown',
        profileUrl,
        name,
        status: 'invited',
        noteSent: note,
        invitedAt: new Date().toISOString()
      });
    } else {
      existing.status = 'invited';
      existing.noteSent = note;
      existing.name = name;
      existing.invitedAt = new Date().toISOString();
    }
    saveLeads();

    res.json({ status: 'success', mode: 'REAL' });
  } catch (error) {
    console.error('Error sending connection request:', error.message);
    if (error.message.includes('already pending')) {
      return res.json({ status: 'already_pending', error: error.message });
    }
    res.status(500).json({ error: error.message });
  }
});

// API Endpoint to Get Inbox
app.get('/api/inbox', async (req, res) => {
  if (mode === 'SIMULATE') {
    const summary = mockInbox.map(c => ({
      id: c.id,
      name: c.name,
      lastMessage: c.lastMessage,
      avatarUrl: c.avatarUrl,
      timeStamp: c.timeStamp,
      status: c.status
    }));
    return res.json({ status: 'success', mode: 'SIMULATE', status: 'neural', conversations: summary });
  }

  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  try {
    const conversations = await automationInstance.getInbox();
    res.json({ status: 'success', mode: 'REAL', conversations });
  } catch (error) {
    console.error('Error fetching inbox:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// API Endpoint to Get Conversation Messages
app.get('/api/inbox/:id/messages', async (req, res) => {
  const { id } = req.params;

  if (mode === 'SIMULATE') {
    const convo = mockInbox.find(c => c.id === id);
    if (!convo) return res.status(404).json({ error: 'Conversation not found.' });
    return res.json({ status: 'success', mode: 'SIMULATE', messages: convo.messages });
  }

  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  try {
    const contactName = req.query.contactName || '';
    const messages = await automationInstance.getConversationMessages(id, contactName);
    res.json({ status: 'success', mode: 'REAL', messages });
  } catch (error) {
    console.error('Error fetching messages:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// API Endpoint to Send Message to Conversation
app.post('/api/inbox/:id/send', async (req, res) => {
  const { id } = req.params;
  const { message } = req.body;
  console.log(`Sending message in thread ${id}: "${message}"`);

  if (mode === 'SIMULATE') {
    const convo = mockInbox.find(c => c.id === id);
    if (!convo) return res.status(404).json({ error: 'Conversation not found.' });

    const newMsg = {
      sender: 'You',
      text: message,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isOutgoing: true
    };
    convo.messages.push(newMsg);
    convo.lastMessage = message;
    convo.timeStamp = 'Just now';

    // Simulate response delay from contact
    simulateReplyDelay(id, message);

    return res.json({ status: 'success', mode: 'SIMULATE' });
  }

  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  try {
    await automationInstance.sendMessage(id, message);
    res.json({ status: 'success', mode: 'REAL' });
  } catch (error) {
    console.error('Error sending message:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Feed engagement background state
let feedEngagementRunning = false;
let feedEngagementLogs = [];
let feedEngagementStats = { postsScanned: 0, commentsWritten: 0 };

// API Endpoint to Run Feed Engagement Agent
app.post('/api/feed/engage', async (req, res) => {
  const { limit, batchLimit, sarvamApiKey, commentTemplate } = req.body;
  const targetLimit = parseInt(limit) || 10;
  const targetBatchLimit = parseInt(batchLimit) || 20;

  if (mode === 'SIMULATE') {
    feedEngagementRunning = true;
    feedEngagementLogs = [];
    feedEngagementStats = { postsScanned: 0, commentsWritten: 0 };
    res.json({ status: 'started' });

    (async () => {
      try {
        const mockAuthors = ['Vikram J. Pandey', 'Sahil Saini', 'Navneet Narula', 'Anmol Gupta', 'Puja Kumari'];
        const mockTopics = ['hiring a React developer', 'excited to launch our new AI agent framework', 'tips on deploying local LLMs', 'product launch update'];

        for (let i = 0; i < targetLimit; i++) {
          if (!feedEngagementRunning) break;
          await new Promise(r => setTimeout(r, 4000));

          const author = mockAuthors[i % mockAuthors.length];
          const topic = mockTopics[i % mockTopics.length];
          const comment = commentTemplate && commentTemplate.trim() !== '' 
            ? commentTemplate.replace(/{author}/g, author).replace(/{first_name}/g, author.split(' ')[0])
            : `Great post about ${topic}! Congrats, ${author.split(' ')[0]}.`;

          feedEngagementStats.postsScanned++;
          feedEngagementStats.commentsWritten++;
          feedEngagementLogs.unshift({
            author,
            postText: `This is a simulated post text about ${topic}.`,
            comment,
            timestamp: new Date().toLocaleTimeString()
          });
        }
      } finally {
        feedEngagementRunning = false;
      }
    })();
    return;
  }

  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  if (feedEngagementRunning) {
    return res.status(400).json({ error: 'Feed engagement agent is already running.' });
  }

  feedEngagementRunning = true;
  feedEngagementLogs = [];
  feedEngagementStats = { postsScanned: 0, commentsWritten: 0 };

  res.json({ status: 'started' });

  // Run in background
  (async () => {
    try {
      await automationInstance.engageFeed(targetLimit, targetBatchLimit, sarvamApiKey, commentTemplate, (logData, currentSuccessCount) => {
        feedEngagementStats.postsScanned = currentSuccessCount + 2; // Scanned estimate
        feedEngagementStats.commentsWritten = currentSuccessCount;
        feedEngagementLogs.unshift(logData);
      });
    } catch (e) {
      console.error('Feed engagement background job failed:', e);
    } finally {
      feedEngagementRunning = false;
    }
  })();
});

// API Endpoint to Get Connection Status
app.get('/api/status', async (req, res) => {
  const isConnected = automationInstance && automationInstance.isLoggedIn;
  res.json({
    status: 'success',
    connected: !!isConnected,
    mode: 'REAL',
    feedEngagement: {
      running: feedEngagementRunning,
      logs: feedEngagementLogs,
      stats: feedEngagementStats
    }
  });
});

// API Endpoint to Check & Auto-Message accepted invites in campaign
app.get('/api/campaign/check', async (req, res) => {
  if (!automationInstance || !automationInstance.isLoggedIn) {
    return res.status(401).json({ error: 'Not connected to LinkedIn.' });
  }

  console.log('[Campaign Auto-Message] Checking for accepted connection invites in the inbox...');
  try {
    const conversations = await automationInstance.getInbox();
    const inboxNames = conversations.map(c => c.name.toLowerCase().trim());

    loadLeads();
    const newlyConnected = [];

    for (const lead of campaignLeads) {
      if (lead.status === 'invited') {
        const matchIndex = inboxNames.indexOf(lead.name.toLowerCase().trim());
        if (matchIndex !== -1) {
          const convo = conversations[matchIndex];
          console.log(`[Campaign Auto-Message] Match found! ${lead.name} has accepted the connection request.`);

          const followUpMessage = `Hi ${lead.name.split(' ')[0]}, thanks for connecting! Looking forward to keeping in touch.`;
          console.log(`[Campaign Auto-Message] Sending auto-message to ${lead.name}: "${followUpMessage}"`);

          await automationInstance.sendMessage(convo.id, followUpMessage);
          lead.status = 'completed';
          lead.messagedAt = new Date().toISOString();
          newlyConnected.push(lead.name);
        }
      }
    }

    if (newlyConnected.length > 0) {
      saveLeads();
    }

    res.json({
      status: 'success',
      newlyConnected,
      totalLeads: campaignLeads.length
    });
  } catch (error) {
    console.error('Error in campaign checks:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// API Endpoint to Disconnect Session
app.post('/api/disconnect', async (req, res) => {
  console.log('Disconnecting session...');
  if (automationInstance) {
    await automationInstance.clearSessionFile();
    await automationInstance.close();
    automationInstance = null;
  }
  res.json({ status: 'success', mode: 'REAL' });
});

app.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`LinkedIn Automation Server listening on port ${PORT}`);
  console.log(`Server running in ${mode} mode by default.`);
  console.log(`====================================================`);
});
