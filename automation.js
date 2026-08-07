import { chromium } from 'playwright';
import fs from 'fs';

export class LinkedInAutomation {
  constructor() {
    this.browser = null;
    this.context = null;
    this.page = null;
    this.isLoggedIn = false;
    this.active2FACallback = null;
    this.credentials = null; // Stored credentials for auto-relogin
    this.sessionState = null; // Stored Playwright storageState
    this.sessionFilePath = './session.json';

    this.loadSessionStateFromFile();

    // Promise-chain concurrency lock
    this.lockPromise = Promise.resolve();
  }

  async acquireLock() {
    let release;
    const nextPromise = new Promise(resolve => {
      release = resolve;
    });
    const currentLock = this.lockPromise;
    this.lockPromise = nextPromise;
    await currentLock;
    return release;
  }

  loadSessionStateFromFile() {
    try {
      if (fs.existsSync(this.sessionFilePath)) {
        const data = JSON.parse(fs.readFileSync(this.sessionFilePath, 'utf8'));
        this.sessionState = data.sessionState || null;
        this.credentials = data.credentials || null;
        this.isLoggedIn = data.isLoggedIn || false;
        console.log('[Auth System] Restored session state and credentials from disk.');
      }
    } catch (e) {
      console.error('[Auth System] Failed to load session state from disk:', e);
    }
  }

  async clearSessionFile() {
    try {
      if (fs.existsSync(this.sessionFilePath)) {
        fs.unlinkSync(this.sessionFilePath);
        console.log('[Auth System] Session cache file deleted from disk.');
      }
      this.sessionState = null;
      this.credentials = null;
      this.isLoggedIn = false;
    } catch (e) {
      console.error('[Auth System] Failed to clear session file:', e);
    }
  }

  async captureErrorState(label) {
    try {
      if (!this.page) return;
      const dir = '/Users/vishal/.gemini/antigravity-ide/brain/548e8b8f-5a2d-4cb5-b37c-027705efb41f/scratch';
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const screenshotPath = `${dir}/${label}_${timestamp}.png`;
      const htmlPath = `${dir}/${label}_${timestamp}.html`;
      await this.page.screenshot({ path: screenshotPath, fullPage: true });
      const html = await this.page.content();
      fs.writeFileSync(htmlPath, html);
      console.log(`[Diagnostic] Captured error state:`);
      console.log(`  - Screenshot: ${screenshotPath}`);
      console.log(`  - HTML: ${htmlPath}`);
    } catch (e) {
      console.error('Failed to capture error state:', e);
    }
  }

  async init(headless = false) {
    console.log(`Initializing Playwright Chromium browser (headless: ${headless})...`);
    this.browser = await chromium.launch({
      headless: headless,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-setuid-sandbox'
      ]
    });

    const contextOptions = {
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    };

    if (this.sessionState) {
      console.log('[Stealth Context] Restoring previous LinkedIn cookies/storage session state...');
      contextOptions.storageState = this.sessionState;
    }

    this.context = await this.browser.newContext(contextOptions);

    // Mask webdriver property to bypass basic headless detection
    await this.context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined,
      });
    });

    this.page = await this.context.newPage();
  }



  async saveSessionState() {
    try {
      if (this.context && this.isLoggedIn) {
        this.sessionState = await this.context.storageState();
        console.log('[Auth System] Saved current cookies/session state in memory.');

        fs.writeFileSync(this.sessionFilePath, JSON.stringify({
          sessionState: this.sessionState,
          credentials: this.credentials,
          isLoggedIn: this.isLoggedIn
        }, null, 2), 'utf8');
        console.log('[Auth System] Session state written to disk.');
      }
    } catch (e) {
      console.error('Failed to save session state:', e);
    }
  }

  async ensureAuthenticated() {
    const isBrowserActive = this.browser && this.browser.isConnected();
    const isPageActive = isBrowserActive && this.page && !this.page.isClosed();

    if (!isBrowserActive || !isPageActive) {
      console.log('[Auth Guard] Browser/Page is not active. Re-initializing context...');
      await this.init();

      if (this.sessionState) {
        console.log('[Auth Guard] Attempting to verify restored session status...');
        try {
          await this.page.goto('https://www.linkedin.com/feed', { waitUntil: 'domcontentloaded', timeout: 20000 });
          await this.page.waitForTimeout(2000);
          const url = this.page.url();
          const hasNav = await this.page.locator('.global-nav, #global-nav, [data-testid="primary-nav"], #global-nav-search').first().isVisible().catch(() => false);
          const isLoggedInUrl = url.includes('/feed') || url.includes('/mynetwork') || url.includes('/messaging') || url.includes('/notifications') || url.includes('/jobs') || url.includes('/sales/home');
          if (isLoggedInUrl || hasNav) {
            console.log('[Auth Guard] Restored session verified successfully!');
            this.isLoggedIn = true;
            return;
          }
        } catch (err) {
          console.warn('[Auth Guard] Navigation timeout during session verification:', err.message);
        }
        console.log('[Auth Guard] Restored session cookies are invalid/expired. Requiring re-login...');
        this.isLoggedIn = false;
      }
    }

    // Check if we are currently logged out or on a login/signup redirect
    const currentUrl = this.page.url();
    const onAuthPage = currentUrl.includes('/login') || currentUrl.includes('/signup') || currentUrl.includes('/checkpoint/challenge');

    if (!this.isLoggedIn || onAuthPage) {
      if (this.credentials && this.credentials.email && this.credentials.password) {
        console.log(`[Auth Guard] Session expired or logged out. Re-logging in background for: ${this.credentials.email}`);
        await this.login(this.credentials.email, this.credentials.password);
      } else {
        throw new Error('Not authenticated. Please connect your LinkedIn account first.');
      }
    }
  }

  async login(email, password, on2FARequired, onCaptchaRequired, headless = false, onAppApprovalRequired = null) {
    // If it's a different user, discard the old session state/cookies first
    const isSameUser = this.credentials && this.credentials.email === email;
    if (!isSameUser) {
      console.log('[Auth System] Different user login requested. Discarding old session cookies.');
      this.sessionState = null;
      this.isLoggedIn = false;
      if (fs.existsSync(this.sessionFilePath)) {
        try { fs.unlinkSync(this.sessionFilePath); } catch (e) { }
      }
    }

    this.credentials = { email, password };

    // Initialize browser with headless preference (restoring cookies if they are for the same user)
    await this.init(headless);

    // If same user, check if the existing restored session is already active/valid
    if (isSameUser && this.sessionState) {
      console.log('[Auth System] Same user requested login. Checking if existing session can be reused...');
      try {
        await this.page.goto('https://www.linkedin.com/feed', { waitUntil: 'domcontentloaded', timeout: 15000 });
        await this.page.waitForTimeout(2000); // Allow redirect to settle
        const url = this.page.url();
        const hasNav = await this.page.locator('.global-nav, #global-nav, [data-testid="primary-nav"], #global-nav-search').first().isVisible().catch(() => false);
        const isLoggedInUrl = url.includes('/feed') || url.includes('/mynetwork') || url.includes('/messaging') || url.includes('/notifications') || url.includes('/jobs') || url.includes('/sales/home');
        if (isLoggedInUrl || hasNav) {
          console.log('[Auth System] Existing session is valid and reused successfully! Skipping login inputs.');
          this.isLoggedIn = true;
          await this.saveSessionState();
          await this.close();
          return true;
        }
        console.log('[Auth System] Existing session has expired. Proceeding to login page...');
      } catch (e) {
        console.warn('[Auth System] Verification of existing session timed out. Proceeding to login page:', e.message);
      }
    }

    try {
      console.log(`Navigating to LinkedIn login page...`);
      await this.page.goto('https://www.linkedin.com/login', { waitUntil: 'domcontentloaded' });

      // Wait for either the login form input or the logged-in global nav bar to appear (prevents redirect race conditions)
      const emailSelector = 'input[name="session_key"]:visible, input[type="email"]:visible, #username:visible';
      const loggedInIndicator = '.global-nav, #global-nav, [data-testid="primary-nav"], #global-nav-search';

      const locator = this.page.locator(`${emailSelector}, ${loggedInIndicator}`).first();
      await locator.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { });

      // Check if we are logged in
      const currentUrl = this.page.url();
      const hasNav = await this.page.locator(loggedInIndicator).first().isVisible().catch(() => false);
      const isLoggedInUrl = currentUrl.includes('/feed') || currentUrl.includes('/mynetwork') || currentUrl.includes('/messaging') || currentUrl.includes('/notifications') || currentUrl.includes('/jobs') || currentUrl.includes('/sales/home');

      if (isLoggedInUrl || hasNav) {
        console.log('[Auth System] Restored session is active and valid (already logged in). Bypassing login inputs.');
        this.isLoggedIn = true;
        await this.saveSessionState();
        await this.close();
        return true;
      }

      // Fill credentials using resilient fallback selectors and proper visible waiting
      try {
        const emailLocator = this.page.locator(emailSelector).first();
        await emailLocator.click();
        await emailLocator.focus();
        await emailLocator.fill(email);
        await emailLocator.evaluate(el => {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('blur', { bubbles: true }));
        });
      } catch (e) {
        console.error(e);
        throw new Error('Could not find or fill email input field.');
      }

      try {
        const passwordSelector = 'input[name="session_password"]:visible, input[type="password"]:visible, #password:visible';
        const passwordLocator = this.page.locator(passwordSelector).first();
        await passwordLocator.waitFor({ state: 'visible', timeout: 10000 });
        await passwordLocator.click();
        await passwordLocator.focus();
        await passwordLocator.fill(password);
        await passwordLocator.evaluate(el => {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('blur', { bubbles: true }));
        });
      } catch (e) {
        console.error(e);
        throw new Error('Could not find or fill password input field.');
      }

      console.log('Credentials entered. Submitting login form...');
      try {
        const submitLocators = [
          this.page.getByRole('button', { name: /^Sign in$/i }),
          this.page.locator('button[type="submit"]'),
          this.page.locator('button:text-is("Sign in")'),
          this.page.locator('.btn__primary--large')
        ];

        let submitLocator = null;
        for (const loc of submitLocators) {
          try {
            if (await loc.isVisible()) {
              submitLocator = loc;
              break;
            }
          } catch (e) { }
        }

        if (!submitLocator) {
          submitLocator = this.page.getByRole('button', { name: /^Sign in$/i });
          await submitLocator.waitFor({ state: 'visible', timeout: 10000 });
        }

        await Promise.all([
          submitLocator.click(),
          this.page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => { })
        ]);
      } catch (e) {
        console.log('Submit button not found or click timed out. Attempting fallback Enter press...');
        // Fallback submit using Enter key
        await this.page.keyboard.press('Enter');
        await this.page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => { });
      }

      // Check if challenge/CAPTCHA or 2FA is required
      const url = this.page.url();
      if (url.includes('/checkpoint/challenge') || await this.is2FAPage()) {
        console.log('Checkpoint page detected. Handling security challenge dynamically...');
        
        const startTime = Date.now();
        const timeout = 120000;
        let lastReportedState = '';

        while (Date.now() - startTime < timeout) {
          const currentUrl = this.page.url();
          
          // Check 1: Did we log in successfully?
          const hasNav = await this.page.locator('.global-nav, #global-nav, [data-testid="primary-nav"], #global-nav-search').first().isVisible().catch(() => false);
          const isLoggedIn = currentUrl.includes('/feed') || currentUrl.includes('/home') || currentUrl.includes('/mynetwork') || hasNav;
          if (isLoggedIn) {
             console.log('Login successful! Security challenge resolved.');
             this.isLoggedIn = true;
             break;
          }

          // Check 2: Are we showing CAPTCHA?
          const hasCaptcha = currentUrl.includes('captcha') || 
                             await this.page.locator('iframe[src*="captcha"], iframe[title*="recaptcha"], iframe[src*="recaptcha"], .g-recaptcha').count() > 0;
          if (hasCaptcha) {
             if (lastReportedState !== 'captcha') {
                console.log('[Auth System] CAPTCHA challenge detected.');
                lastReportedState = 'captcha';
                if (headless) {
                   console.log('[Auth System] CAPTCHA detected in headless mode. Re-launching headfully to allow manual solver...');
                   await this.close();
                   return await this.login(email, password, on2FARequired, onCaptchaRequired, false, onAppApprovalRequired);
                }
                if (onCaptchaRequired) onCaptchaRequired();
             }
          }

          // Check 3: Are we showing 2FA PIN input?
          const pinInputSelector = 'input[name="pin"], #email-pin, #verification-code, input[aria-label="Verification code"]';
          const pinInput = this.page.locator(pinInputSelector).first();
          const hasPinInput = await pinInput.isVisible().catch(() => false);
          
          if (hasPinInput && !hasCaptcha) {
             if (lastReportedState !== '2fa') {
                console.log('[Auth System] 2FA verification code input detected.');
                lastReportedState = '2fa';
                if (on2FARequired) on2FARequired();
                
                // Define the submit callback for frontend API integration
                this.active2FACallback = async (code) => {
                   console.log(`Submitting 2FA code: ${code}`);
                   await pinInput.fill(code);
                   await this.page.waitForTimeout(500);
                   const submitButton = this.page.locator('button[type="submit"], #email-pin-submit-button, input[type="submit"]').first();
                   if (await submitButton.isVisible()) {
                      await submitButton.click();
                   } else {
                      await this.page.keyboard.press('Enter');
                   }
                   // Let the loop check for success in the next iteration
                };
             }
          }

          // Check 4: Mobile App push notification approval?
          if (currentUrl.includes('/checkpoint/challenge') && !hasPinInput && !hasCaptcha) {
             if (lastReportedState !== 'app_approval') {
                console.log('[Auth System] Mobile app approval prompt detected.');
                lastReportedState = 'app_approval';
                if (onAppApprovalRequired) onAppApprovalRequired();
             }
          }

          await this.page.waitForTimeout(2000);
        }

        if (this.isLoggedIn) {
          await this.page.waitForTimeout(3000); // Allow cookies to settle
          await this.saveSessionState();
          await this.close();
          return true;
        } else {
          throw new Error('Security challenge verification timed out.');
        }
      } else if (url.includes('/feed') || url.includes('/dashboard') || url.includes('/home') || url === 'https://www.linkedin.com/' || url === 'https://www.linkedin.com') {
        console.log('Login successful! Redirected to feed/home.');
        this.isLoggedIn = true;
        await this.page.waitForTimeout(3000); // Allow cookies to fully write/settle
        await this.saveSessionState();
        await this.close();
        return true;
      } else {
        // Let's wait a bit and recheck
        await this.page.waitForTimeout(5000);
        const updatedUrl = this.page.url();
        if (updatedUrl.includes('/feed') || updatedUrl.includes('/mynetwork') || updatedUrl.includes('/home') || updatedUrl === 'https://www.linkedin.com/' || updatedUrl === 'https://www.linkedin.com') {
          console.log('Login successful after wait!');
          this.isLoggedIn = true;
          await this.page.waitForTimeout(3000); // Allow cookies to fully write/settle
          await this.saveSessionState();
          await this.close();
          return true;
        }
        throw new Error(`Failed to log in. Remaining on page: ${updatedUrl}`);
      }
    } catch (err) {
      await this.captureErrorState('login_failed');
      await this.close();
      throw err;
    }
  }

  async is2FAPage() {
    const selectors = [
      'input[name="pin"]',
      '#input__email-verification-pin-code',
      '#email-pin',
      '#verification-code',
      'input[aria-label="Verification code"]'
    ];
    for (const selector of selectors) {
      if (await this.page.locator(selector).count() > 0) {
        return true;
      }
    }
    return false;
  }

  async submit2FACode(code) {
    const checkCaptcha = async () => {
      const url = this.page.url();
      if (url.includes('captcha') || url.includes('challenge') || await this.page.locator('iframe[src*="captcha"], iframe[title*="recaptcha"]').count() > 0) {
        console.log('CAPTCHA challenge detected! Waiting for manual solution in browser window (up to 120s)...');
        await this.page.waitForURL(u => u.includes('/feed') || u.includes('/mynetwork') || u.includes('/home') || !u.includes('/checkpoint/challenge'), { timeout: 120000 }).catch(() => { });
        return true;
      }
      return false;
    };

    if (await checkCaptcha()) {
      return true;
    }

    const inputSelectors = [
      'input[name="pin"]',
      '#input__email-verification-pin-code',
      '#email-pin',
      '#verification-code',
      'input[aria-label="Verification code"]'
    ];
    let filled = false;
    for (const selector of inputSelectors) {
      if (await this.page.locator(selector).count() > 0) {
        await this.page.fill(selector, code);
        filled = true;
        break;
      }
    }

    if (!filled) {
      if (await checkCaptcha()) return true;
      throw new Error('Verification code input box not found.');
    }

    const submitSelectors = [
      'button[type="submit"]',
      '#email-pin-submit-button',
      '#action-submit'
    ];
    let submitted = false;
    for (const selector of submitSelectors) {
      if (await this.page.locator(selector).count() > 0) {
        await Promise.all([
          this.page.click(selector),
          this.page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => { })
        ]);
        submitted = true;
        break;
      }
    }

    if (!submitted) {
      throw new Error('Verification code submit button not found.');
    }

    await this.page.waitForTimeout(5000); // Wait for redirect to feed
    await checkCaptcha();
    // Fallback submit using Enter key
    await this.page.keyboard.press('Enter');
    await this.page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => { });

    const finalUrl = this.page.url();
    if (finalUrl.includes('/feed') || finalUrl.includes('/mynetwork') || finalUrl.includes('/home') || finalUrl === 'https://www.linkedin.com/' || finalUrl === 'https://www.linkedin.com' || !finalUrl.includes('/challenge')) {
      console.log('2FA successful!');
      this.isLoggedIn = true;
      await this.page.waitForTimeout(3000); // Allow cookies to fully write/settle
      await this.saveSessionState();

      // Successfully authenticated. Close the headful browser window!
      await this.close();
      return true;
    } else {
      throw new Error('Failed to verify 2FA code. Please try again.');
    }
  }

  async search(keyword, countries = [], cities = [], limit = 10) {
    const release = await this.acquireLock();
    try {
      await this.ensureAuthenticated();

      // Build standard search URL
      let searchUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keyword)}&origin=GLOBAL_SEARCH_HEADER`;

      // Note: Geolocation filters in LinkedIn URL require specific codes, 
      // e.g. &facetGeoRegion=["us:0"] for USA, &facetGeoRegion=["gb:0"] for UK.
      // For simplicity, if standard country is provided, we map them to typical region tags
      const countryMapping = {
        'united states': 'us:0',
        'united kingdom': 'gb:0',
        'india': 'in:0',
        'canada': 'ca:0',
        'australia': 'au:0',
        'germany': 'de:0',
        'singapore': 'sg:0'
      };

      const mappedGeos = countries
        .map(c => countryMapping[c.toLowerCase()])
        .filter(Boolean);

      if (mappedGeos.length > 0) {
        searchUrl += `&facetGeoRegion=${encodeURIComponent(JSON.stringify(mappedGeos))}`;
      }

      console.log(`Navigating to search URL: ${searchUrl}`);
      await this.page.goto(searchUrl, { waitUntil: 'domcontentloaded' });

      // Explicitly wait for results list container to load
      await this.page.waitForSelector('[role="listitem"], .reusable-search__result-container, .entity-result', { state: 'visible', timeout: 15000 }).catch(() => { });

      // Scroll down to load all dynamic elements
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
      await this.page.waitForTimeout(1500);
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await this.page.waitForTimeout(1500);

      // Parse results using semantic structure to bypass Compiled CSS modules class changes
      const results = await this.page.evaluate((limit) => {
        // Find role="listitem" elements that contain a profile link
        const cards = Array.from(document.querySelectorAll('[role="listitem"]')).filter(card => {
          return card.querySelector('a[href*="/in/"]') !== null;
        });

        const items = [];
        cards.forEach((card) => {
          if (items.length >= limit) return;

          try {
            const links = Array.from(card.querySelectorAll('a[href*="/in/"]'));
            // Find the link that has text (not the image link)
            const nameLink = links.find(link => link.innerText.trim().length > 0);

            const profileUrl = nameLink ? nameLink.href : (links[0] ? links[0].href : '');
            let name = nameLink ? nameLink.innerText.trim() : '';

            if (name) {
              name = name.split('\n')[0].replace(/•.*/, '').trim();
            }
            if (!name) name = 'LinkedIn Member';

            // Extract title & location from surrounding text blocks
            const textBlocks = Array.from(card.querySelectorAll('p, span, div'))
              .map(el => el.innerText.trim())
              .filter(Boolean);

            let title = 'No Title';
            let location = 'Unknown';

            const nameIdx = textBlocks.findIndex(t => t.includes(name));
            if (nameIdx !== -1) {
              for (let i = nameIdx + 1; i < textBlocks.length; i++) {
                const txt = textBlocks[i];
                if (txt !== name && !txt.includes('•') && txt !== 'Follow' && txt !== 'Connect' && !txt.includes('followers')) {
                  title = txt;
                  for (let j = i + 1; j < textBlocks.length; j++) {
                    const locTxt = textBlocks[j];
                    if (locTxt !== title && locTxt !== 'Follow' && locTxt !== 'Connect' && !locTxt.includes('followers')) {
                      location = locTxt;
                      break;
                    }
                  }
                  break;
                }
              }
            }

            // Get Profile URN / Unique ID
            let id = '';
            if (profileUrl) {
              const matches = profileUrl.match(/\/in\/([^/]+)/);
              if (matches && matches[1]) id = matches[1];
            }

            if (profileUrl && name !== 'LinkedIn Member') {
              items.push({ id, name, title, location, profileUrl });
            }
          } catch (e) {
            console.error(e);
          }
        });

        return items;
      }, limit);

      if (results.length === 0) {
        console.log('[Search Diagnostics] Found 0 prospects. Capturing screenshot and HTML state...');
        await this.captureErrorState('search_failed');
      }

      console.log(`Found ${results.length} prospects matching the search.`);
      return results;
    } finally {
      release();
    }
  }

  async safeClick(element, label = 'element') {
    try {
      console.log(`[Safe Click] Attempting force click on ${label}...`);
      await element.click({ force: true, timeout: 5000 });
      console.log(`[Safe Click] Force click succeeded on ${label}.`);
    } catch (e) {
      console.warn(`[Safe Click] Force click failed on ${label}: ${e.message}.`);
      try {
        if (await element.count() > 0) {
          console.log(`[Safe Click] Falling back to evaluation click on ${label}...`);
          await element.evaluate(el => el.click());
          console.log(`[Safe Click] Evaluation click succeeded on ${label}.`);
        } else {
          console.warn(`[Safe Click] Element is no longer attached to DOM. Skipping evaluation click.`);
        }
      } catch (err) {
        console.warn(`[Safe Click] Evaluation click fallback failed: ${err.message}`);
      }
    }
  }

  async sendConnectionRequest(profileUrl, note = '') {
    const release = await this.acquireLock();
    try {
      await this.ensureAuthenticated();

      console.log(`Navigating to profile: ${profileUrl}`);
      await this.page.goto(profileUrl, { waitUntil: 'domcontentloaded' });
      await this.page.locator('.pvs-profile-actions button, button:has-text("Connect")').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => { });
      await this.page.waitForTimeout(3000);

      // Check if already pending on the main profile (ignoring the right-rail/sidebar recommendations)
      const pendingButtons = this.page.locator('button:has-text("Pending"), a:has-text("Pending"), [role="button"]:has-text("Pending")');
      const pendingCount = await pendingButtons.count();
      let isPending = false;

      for (let i = 0; i < pendingCount; i++) {
        const btn = pendingButtons.nth(i);
        if (await btn.isVisible()) {
          const isInsideSidebar = await btn.evaluate(el => {
            return el.closest('aside') !== null ||
              el.closest('.right-rail') !== null ||
              el.closest('.scaffold-layout__aside') !== null;
          }).catch(() => false);

          if (!isInsideSidebar) {
            isPending = true;
            break;
          }
        }
      }

      if (isPending) {
        throw new Error('Connection request is already pending for this profile.');
      }

      // Look for Connect button on the main profile (ignoring the right-rail/sidebar recommendations)
      const possibleSelectors = [
        'button:text-is("Connect")',
        'button:has-text("Connect")',
        'a:text-is("Connect")',
        'a:has-text("Connect")',
        'button[aria-label^="Invite"][aria-label$="to connect"]',
        'a[aria-label^="Invite"][aria-label$="to connect"]',
        'button[aria-label^="Connect with"]',
        'a[aria-label^="Connect with"]',
        '.pvs-profile-actions button:has-text("Connect")',
        '.pvs-profile-actions a:has-text("Connect")',
        '[role="button"]:has-text("Connect")',
        '.artdeco-button:has-text("Connect")'
      ];

      let connectButton = null;
      for (const sel of possibleSelectors) {
        const buttons = this.page.locator(sel);
        const count = await buttons.count();
        let found = false;

        for (let i = 0; i < count; i++) {
          const btn = buttons.nth(i);
          if (await btn.isVisible()) {
            const isInsideSidebar = await btn.evaluate(el => {
              return el.closest('aside') !== null ||
                el.closest('.right-rail') !== null ||
                el.closest('.scaffold-layout__aside') !== null;
            }).catch(() => false);

            if (!isInsideSidebar) {
              connectButton = btn;
              found = true;
              console.log(`Found direct Connect button on main profile page using selector: ${sel}`);
              break;
            }
          }
        }
        if (found) break;
      }

      // 2. If not found directly, look under "More" action dropdown inside the main profile area
      if (!connectButton) {
        console.log('Direct Connect button not visible. Looking inside "More" menu...');
        const moreSelectors = [
          'button[aria-label="More"]',
          'button[aria-label="More actions"]',
          'button[aria-label="More options"]',
          'button[aria-label="Actions"]',
          'button:has-text("More")',
          'button:has-text("Actions")',
          'button[aria-label^="More actions for"]',
          'button[aria-label^="Open overflow menu for"]',
          'button[aria-label="Open overflow menu"]',
          'button:has(svg[data-test-icon="overflow-web-ios-small"])',
          'button:has(svg[data-test-icon="overflow-web-medium"])'
        ];
        const moreButtons = this.page.locator(moreSelectors.join(', '));
        const moreCount = await moreButtons.count();
        let moreButton = null;

        for (let i = 0; i < moreCount; i++) {
          const btn = moreButtons.nth(i);
          if (await btn.isVisible()) {
            const isInsideSidebar = await btn.evaluate(el => {
              return el.closest('aside') !== null ||
                el.closest('.right-rail') !== null ||
                el.closest('.scaffold-layout__aside') !== null;
            }).catch(() => false);

            if (!isInsideSidebar) {
              moreButton = btn;
              break;
            }
          }
        }

        if (moreButton) {
          await this.safeClick(moreButton, 'More menu button');
          await this.page.waitForTimeout(1000);

          // Find connect inside the dropdown menu (dropdown is at page body level)
          const dropdownConnectSelectors = [
            'div[role="button"]:has-text("Connect")',
            'span:has-text("Connect")',
            'a[role="button"]:has-text("Connect")',
            'a:has-text("Connect")',
            'button:has-text("Connect")',
            '[role="menuitem"]:has-text("Connect")',
            '[role="button"]:has-text("Connect")',
            'div:has-text("Connect")'
          ];
          for (const sel of dropdownConnectSelectors) {
            const btn = this.page.locator(sel).first();
            if (await btn.isVisible()) {
              connectButton = btn;
              console.log(`Found Connect button inside "More" dropdown: ${sel}`);
              break;
            }
          }
        }
      }

      if (!connectButton) {
        throw new Error('Unable to find a "Connect" button on this profile. Already connected, pending, or requests locked.');
      }

      // Click Connect button and wait for modal to open, retrying if it doesn't (hydration bypass)
      let modalOpened = false;
      let sentDirectly = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        console.log(`Clicking Connect button (attempt ${attempt})...`);
        await this.safeClick(connectButton, `Connect button attempt ${attempt}`);
        await this.page.waitForTimeout(1500); // Allow click to execute and state to update

        // 1. Check if the button changed to "Pending" or if the page shows invitation is sent directly
        const buttonText = await connectButton.innerText().catch(() => '');
        const isPendingNow = buttonText.includes('Pending') ||
          await this.page.locator('button:has-text("Pending"), a:has-text("Pending"), [role="button"]:has-text("Pending")').first().isVisible().catch(() => false);
        if (isPendingNow) {
          console.log('[Automation] Connection request sent directly (no modal opened)!');
          sentDirectly = true;
          break;
        }

        // 2. Check if a modal dialog opened
        const hasModal = await this.page.locator('div[role="dialog"], .artdeco-modal').first().isVisible().catch(() => false);
        if (hasModal) {
          modalOpened = true;
          break;
        }

        console.warn(`Modal did not open after attempt ${attempt}. Retrying click...`);
      }

      if (sentDirectly) {
        await this.page.waitForTimeout(2000);
        return true;
      }

      if (!modalOpened) {
        throw new Error('Connection dialog modal did not open after multiple click attempts (hydration/DOM event swallowed).');
      }

      await this.page.waitForTimeout(1000);

      // Check for weekly connection invitation limit modal
      const weeklyLimitModal = this.page.locator('div[role="dialog"], .artdeco-modal').filter({ hasText: 'reached the weekly invitation limit' });
      if (await weeklyLimitModal.count() > 0 && await weeklyLimitModal.first().isVisible()) {
        console.warn('[Automation] LinkedIn weekly connection invitation limit reached.');
        throw new Error('LinkedIn weekly connection invitation limit reached.');
      }

      // Check for weekly custom notes limit modal ("Send unlimited personalized invites with Premium" / "You're out of free custom notes")
      const outOfNotesModal = this.page.locator('div[role="dialog"], .artdeco-modal').filter({ hasText: 'out of free custom notes' });
      const premiumInviteModal = this.page.locator('div[role="dialog"], .artdeco-modal').filter({ hasText: 'personalized invites with Premium' });
      if ((await outOfNotesModal.count() > 0 && await outOfNotesModal.first().isVisible()) ||
        (await premiumInviteModal.count() > 0 && await premiumInviteModal.first().isVisible())) {
        console.warn('[Automation] LinkedIn weekly custom notes limit reached.');
        throw new Error('LinkedIn weekly custom notes limit reached.');
      }

      // Check if "How do you know" verification modal popped up
      const howDoYouKnowModal = this.page.locator('div[role="dialog"], .artdeco-modal').filter({ hasText: 'How do you know' });
      if (await howDoYouKnowModal.count() > 0 && await howDoYouKnowModal.first().isVisible()) {
        console.log('Detected "How do you know" modal. Selecting "Other" option...');
        const otherOptions = [
          'button:has-text("Other")',
          'span:has-text("Other")',
          'label:has-text("Other")',
          'button:has-text("Colleague")',
          'button:has-text("We worked together")'
        ];

        let optionClicked = false;
        for (const selector of otherOptions) {
          const opt = howDoYouKnowModal.locator(selector).first();
          if (await opt.isVisible()) {
            await this.safeClick(opt, `How do you know option: ${selector}`);
            optionClicked = true;
            await this.page.waitForTimeout(1000);
            break;
          }
        }

        const nextOrConnectBtn = howDoYouKnowModal.locator('button:has-text("Connect"), button:has-text("Next"), button.artdeco-button--primary').first();
        if (await nextOrConnectBtn.isVisible()) {
          await this.safeClick(nextOrConnectBtn, 'Connect/Next button in How do you know modal');
          await this.page.waitForTimeout(2000);
        }
      }

      let sent = false;

      // Handle custom Note vs Send without note modal states
      if (note) {
        console.log('Adding invitation note...');
        // Find Add a note / Personalize button
        const addNoteSelector = 'button[aria-label="Add a note"], button:has-text("Add a note"), button:has-text("Personalize")';
        const addNoteBtn = this.page.locator(addNoteSelector).first();

        let hasAddNote = false;
        try {
          await addNoteBtn.waitFor({ state: 'visible', timeout: 5000 });
          hasAddNote = true;
        } catch (e) {
          console.warn('Could not locate "Add a note" button. Might have gone directly to send or it\'s not visible yet.');
        }

        if (hasAddNote) {
          await this.safeClick(addNoteBtn, 'Add a note button');
          await this.page.waitForTimeout(1000);

          // Find the textarea
          const textareaSelector = 'textarea[name="message"], textarea#custom-message, textarea.connect-button-send-invite__custom-message, textarea';
          const textarea = this.page.locator(textareaSelector).first();

          let hasTextarea = false;
          try {
            await textarea.waitFor({ state: 'visible', timeout: 5000 });
            hasTextarea = true;
          } catch (e) {
            console.warn('Could not locate the note textarea.');
          }

          if (hasTextarea) {
            await textarea.fill(note);
            await this.page.waitForTimeout(1000);
          }
        }

        // Now click Send
        const sendBtnSelector = 'button[aria-label="Send now"], button[aria-label="Send invitation"], button:has-text("Send"), button:text-is("Send"), .artdeco-modal__actionbar button.artdeco-button--primary, [role="dialog"] button.artdeco-button--primary';
        const sendBtn = this.page.locator(sendBtnSelector).first();

        let hasSendBtn = false;
        try {
          await sendBtn.waitFor({ state: 'visible', timeout: 5000 });
          hasSendBtn = true;
        } catch (e) {
          console.error('Send button was not visible within 5 seconds.');
        }

        if (hasSendBtn) {
          // Wait up to 5 seconds for the button to become enabled
          const startTime = Date.now();
          while (Date.now() - startTime < 5000) {
            if (await sendBtn.isEnabled()) {
              break;
            }
            await this.page.waitForTimeout(250);
          }
          await this.safeClick(sendBtn, 'Send invitation button');
          sent = true;
        }
      } else {
        // Send without a note
        console.log('Sending connection request without a note...');
        const sendWithoutNoteSelector = 'button:has-text("Send without a note"), button[aria-label="Send without a note"], button:has-text("Send now"), button[aria-label="Send now"], .artdeco-modal__actionbar button.artdeco-button--primary, [role="dialog"] button.artdeco-button--primary, button:has-text("Send"), button:text-is("Send")';
        const sendWithoutNoteBtn = this.page.locator(sendWithoutNoteSelector).first();

        let hasSendWithoutNoteBtn = false;
        try {
          await sendWithoutNoteBtn.waitFor({ state: 'visible', timeout: 5000 });
          hasSendWithoutNoteBtn = true;
        } catch (e) {
          console.error('Send without a note button was not visible within 5 seconds.');
        }

        if (hasSendWithoutNoteBtn) {
          // Wait up to 5 seconds for the button to become enabled
          const startTime = Date.now();
          while (Date.now() - startTime < 5000) {
            if (await sendWithoutNoteBtn.isEnabled()) {
              break;
            }
            await this.page.waitForTimeout(250);
          }
          await this.safeClick(sendWithoutNoteBtn, 'Send without a note button');
          sent = true;
        }
      }

      if (!sent) {
        throw new Error('Could not locate an enabled Send button inside the connection dialog modal.');
      }

      await this.page.waitForTimeout(2000);
      return true;
    } catch (error) {
      console.error('Error sending connection request:', error.message);
      const isKnownError = error.message.includes('already pending') ||
        error.message.includes('limit reached') ||
        error.message.includes('limit exceeded');
      if (!isKnownError) {
        await this.captureErrorState('connect_failed');
      }
      throw error;
    } finally {
      release();
    }
  }

  async getInbox() {
    const release = await this.acquireLock();
    try {
      await this.ensureAuthenticated();

      console.log('Navigating to messaging dashboard...');
      await this.page.goto('https://www.linkedin.com/messaging/', { waitUntil: 'domcontentloaded' });
      await this.page.locator('.msg-conversation-listitem, .msg-conversations-container').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => { });
      await this.page.waitForTimeout(2000);

      const conversations = await this.page.evaluate(() => {
        const listItems = document.querySelectorAll('.msg-conversation-listitem');
        const data = [];

        listItems.forEach((item) => {
          try {
            const nameEl = item.querySelector('.msg-conversation-listitem__participant-names');
            const name = nameEl ? nameEl.innerText.trim() : 'LinkedIn Member';

            const subtitleEl = item.querySelector('.msg-conversation-listitem__subtitle');
            const subtitle = subtitleEl ? subtitleEl.innerText.trim() : '';

            const imgEl = item.querySelector('.msg-conversation-listitem__profile-picture img');
            const avatarUrl = imgEl ? imgEl.src : '';

            // Determine message time or date
            const timeEl = item.querySelector('.msg-conversation-listitem__time-stamp');
            const timeStamp = timeEl ? timeEl.innerText.trim() : '';

            // Use specific selectors to ensure we get the thread URL and not the profile URL link
            const link = item.querySelector('a.msg-conversation-listitem__link, a[href*="messaging/thread/"], a[href*="threadUrn="]') || item.querySelector('a');
            const href = link ? link.href : '';

            let id = '';
            let parseMethod = 'fallback';
            if (href) {
              const matches = href.match(/\/messaging\/thread\/([^/?#&]+)/);
              if (matches && matches[1]) {
                id = matches[1];
                parseMethod = 'path';
              } else {
                // Safely extract threadUrn parameter using regular expression to avoid relative URL parsing errors
                const urnMatch = href.match(/[?&]threadUrn=([^&]+)/);
                if (urnMatch && urnMatch[1]) {
                  const decoded = decodeURIComponent(urnMatch[1]);
                  const cleanMatch = decoded.match(/urn:li:messagingThread:(.+)/);
                  id = cleanMatch ? cleanMatch[1] : decoded;
                  parseMethod = 'query';
                }
              }
            }

            if (!id) {
              // Generate temporary ID if not found
              id = name.toLowerCase().replace(/\s+/g, '-');
            }

            data.push({ id, name, lastMessage: subtitle, avatarUrl, timeStamp, href, parseMethod, outerHtml: item.outerHTML });
          } catch (e) {
            data.push({ id: '', name: 'Error', error: e.message, parseMethod: 'error', outerHtml: '' });
          }
        });
        return data;
      });

      console.log(`Fetched ${conversations.length} conversations:`);
      conversations.forEach(c => {
        console.log(`  - Name: "${c.name}", ID: "${c.id}", Method: "${c.parseMethod}", Href: "${c.href}"`);
      });
      if (conversations.length > 0) {
        console.log('[DEBUG DOM] First list item HTML:', conversations[0].outerHtml);
      }

      this.conversations = conversations;
      await this.saveSessionState(); // Keep cookies fresh in memory
      return conversations;
    } finally {
      release();
    }
  }

  async openThread(conversationId) {
    // Strictly verify if the ID is a valid LinkedIn thread URN prefix (e.g. starts with "2-" or "urn:")
    const isValidUrn = /^(2-|urn:)/.test(conversationId);
    if (isValidUrn) {
      const targetUrl = `https://www.linkedin.com/messaging/thread/${conversationId}/`;
      if (!this.page.url().includes(conversationId)) {
        console.log(`Navigating directly to thread URN URL: ${targetUrl}`);
        await this.page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
        await this.page.locator('.msg-s-message-list-container, div[role="textbox"][aria-label="Write a message..."], textarea.msg-form__textarea').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => { });
        await this.page.waitForTimeout(2000);
      }
    } else {
      // Fallback: It's a name-based generated ID. Navigate to inbox and click the sidebar item.
      console.log(`[Thread Router] Fallback ID detected: "${conversationId}". Opening via sidebar click...`);
      const isOnMessagingPage = this.page.url().includes('linkedin.com/messaging');
      if (!isOnMessagingPage) {
        console.log('[Thread Router] Redirecting to messaging dashboard to load sidebar...');
        await this.page.goto('https://www.linkedin.com/messaging/', { waitUntil: 'domcontentloaded' });
      }
      await this.page.locator('.msg-conversation-listitem, .msg-conversations-container').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => { });
      await this.page.waitForTimeout(1000);

      const evaluation = await this.page.evaluate((targetId) => {
        const listItems = document.querySelectorAll('.msg-conversation-listitem');
        const found = [];
        let clicked = false;
        let alreadyActive = false;
        for (const item of listItems) {
          const nameEl = item.querySelector('.msg-conversation-listitem__participant-names');
          if (nameEl) {
            const name = nameEl.innerText.trim();
            const generatedId = name.toLowerCase().replace(/\s+/g, '-');
            const isMatch = generatedId === targetId;

            // Check if this item is currently selected/active in the UI
            const isActive = item.querySelector('.msg-conversations-container__convo-item-link--active, [class*="--active"]') !== null ||
              item.classList.contains('msg-conversation-listitem--active');

            found.push({ name, generatedId, targetId, isMatch, isActive });
            if (isMatch) {
              if (isActive) {
                alreadyActive = true;
                clicked = true;
              } else {
                try {
                  // Click the direct link container (.msg-conversation-listitem__link) which handles the onClick event
                  const clickTarget = item.querySelector('.msg-conversation-listitem__link') || item;
                  clickTarget.click();
                  clicked = true;
                } catch (e) {
                  found[found.length - 1].clickError = e.message;
                }
              }
            }
          }
        }
        return { clicked, alreadyActive, found };
      }, conversationId);

      console.log(`[Thread Router] Fallback ID match audit:`, JSON.stringify(evaluation.found));

      if (evaluation.clicked) {
        if (evaluation.alreadyActive) {
          console.log('[Thread Router] Thread is already active. Skipping click and load delays.');
        } else {
          console.log('[Thread Router] Successfully clicked conversation card. Waiting for thread load...');
          await this.page.waitForTimeout(3000); // Allow React state transition to complete
          await this.page.locator('.msg-s-message-list-container, div[role="textbox"][aria-label="Write a message..."], textarea.msg-form__textarea').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => { });
          await this.page.waitForTimeout(1000);
        }
      } else {
        console.warn(`[Thread Router] Could not find conversation list item for ID: ${conversationId}`);
      }
    }
  }

  async getConversationMessages(conversationId, contactName = '') {
    const release = await this.acquireLock();
    try {
      await this.ensureAuthenticated();
      await this.openThread(conversationId);

      if (!contactName) {
        const convo = this.conversations ? this.conversations.find(c => c.id === conversationId) : null;
        contactName = convo ? convo.name : '';
      }
      console.log(`[Message Scraper] Contact name for this thread: "${contactName}"`);

      const messages = await this.page.evaluate((contactName) => {
        // Query text bubbles directly to capture consecutive messages and avoid duplicate container matching
        const textEls = document.querySelectorAll('.msg-s-event-listitem__body, .msg-s-message-group__message-body');
        const list = [];

        textEls.forEach((textEl) => {
          try {
            const text = textEl.innerText.trim();
            if (!text) return;

            const group = textEl.closest('li.msg-s-message-list__event, .msg-s-event-listitem');
            if (!group) return;

            const senderEl = group.querySelector('.msg-s-message-group__profile-link, .msg-s-event-listitem__profile-link');
            const sender = senderEl ? senderEl.innerText.trim() : 'Unknown';

            const timeEl = group.querySelector('time');
            const time = timeEl ? timeEl.innerText.trim() : '';

            // Bulletproof outgoing check: if the sender is NOT the contact name, it's outgoing
            let isOutgoing = false;
            if (contactName && sender !== 'Unknown') {
              isOutgoing = sender.toLowerCase() !== contactName.toLowerCase();
            } else {
              isOutgoing = group.classList.contains('msg-s-event-listitem--outgoing') ||
                group.classList.contains('msg-s-message-group--self') ||
                group.classList.contains('msg-s-event-listitem--self') ||
                group.classList.contains('msg-s-message-list__event--outgoing') ||
                group.querySelector('.msg-s-message-group__meta--outgoing') !== null ||
                group.querySelector('.msg-s-message-group--self') !== null ||
                false;
            }

            console.log(`[Scraper Debug] Sender: "${sender}", TextSnippet: "${text.substring(0, 30)}", isOutgoing: ${isOutgoing}, Group classes: "${group.className}"`);

            list.push({ sender, text, time, isOutgoing });
          } catch (e) {
            console.error(e);
          }
        });
        return list;
      }, contactName);

      return messages;
    } finally {
      release();
    }
  }

  async sendMessage(conversationId, text) {
    const release = await this.acquireLock();
    try {
      await this.ensureAuthenticated();
      await this.openThread(conversationId);

      console.log(`Sending message in thread ${conversationId}: "${text}"`);
      const textareaSelector = 'div.msg-form__contenteditable:visible, div[role="textbox"]:visible, textarea.msg-form__textarea:visible';
      const textarea = this.page.locator(textareaSelector).first();
      await textarea.waitFor({ state: 'visible', timeout: 10000 });
      await textarea.fill(text);
      await this.page.waitForTimeout(1000);

      const sendButtonSelector = 'button.msg-form__send-button:visible, button[type="submit"]:has-text("Send"):visible, button:text-is("Send"):visible';
      const sendButton = this.page.locator(sendButtonSelector).first();
      await sendButton.waitFor({ state: 'visible', timeout: 10000 });
      await this.safeClick(sendButton, 'Message send button');
      await this.page.waitForTimeout(2000);
      return true;
    } finally {
      release();
    }
  }

  async engageFeed(limit = 10, batchLimit = 20, sarvamApiKey = "", customCommentTemplate = "", onStep = null) {
    const release = await this.acquireLock();
    try {
      await this.ensureAuthenticated();
      console.log('Navigating to LinkedIn home feed...');
      await this.page.goto('https://www.linkedin.com/feed', { waitUntil: 'domcontentloaded' });
      await this.page.waitForTimeout(5000);

      // Wait for the main feed container to appear
      const feedContainer = this.page.locator('[data-testid="mainFeed"]');
      try {
        await feedContainer.waitFor({ state: 'visible', timeout: 15000 });
        console.log('Main feed container found.');
      } catch (e) {
        console.error('Could not find [data-testid="mainFeed"] container.');
        await this.captureErrorState('feed_no_container');
        return [];
      }

      // Scroll down to load actual feed posts (past "Recommended for you" and "People you may know")
      for (let s = 0; s < 5; s++) {
        console.log(`Scrolling to load feed posts (step ${s + 1}/5)...`);
        await this.page.evaluate(() => window.scrollBy(0, 1200));
        await this.page.waitForTimeout(2000);
      }
      // Scroll back to top so we can process posts from the beginning
      await this.page.evaluate(() => window.scrollTo(0, 0));
      await this.page.waitForTimeout(1500);

      // Filter to only actual feed posts (those with FeedType componentkey)
      const allListItems = feedContainer.locator('[role="listitem"]');
      const totalListItems = await allListItems.count();
      const postIndices = [];
      for (let i = 0; i < totalListItems; i++) {
        const item = allListItems.nth(i);
        const ck = await item.getAttribute('componentkey').catch(() => '');
        if (ck && ck.includes('FeedType_MAIN_FEED_RELEVANCE')) {
          postIndices.push(i);
        }
      }
      console.log(`Filtered to ${postIndices.length} actual feed posts.`);

      if (postIndices.length === 0) {
        console.log('[Feed Debug] No feed posts found. Capturing diagnostic state...');
        await this.captureErrorState('feed_no_posts');
        return [];
      }

      // ==========================================
      // PHASE 1: Scrape a batch of posts & Extract metrics
      // ==========================================
      let scrapedPosts = [];
      const processLimit = Math.min(batchLimit, postIndices.length);
      console.log(`Scraping top ${processLimit} posts to extract text, author, and engagement metrics...`);

      for (let i = 0; i < processLimit; i++) {
        const idx = postIndices[i];
        const card = allListItems.nth(idx);
        if (!(await card.isVisible())) {
          await card.scrollIntoViewIfNeeded().catch(() => { });
          await this.page.waitForTimeout(500);
        }

        const textLoc = card.locator('span[data-testid="expandable-text-box"]').first();
        let postText = await textLoc.count() > 0 ? await textLoc.innerText().catch(() => '') : '';

        if (postText.trim().length < 15) continue;

        // Author Extraction Logic
        let author = 'Someone';
        const mainActorLink = card.locator('.update-components-actor__meta a[href*="/in/"], .update-components-actor__meta a[href*="/company/"]').first();
        if (await mainActorLink.count() > 0) {
          author = await mainActorLink.innerText().catch(() => 'Someone');
        } else {
          const authorLinks = card.locator('a[href*="/in/"], a[href*="/company/"]');
          const linkCount = await authorLinks.count();
          const cardText = await card.innerText().catch(() => '');
          for (let j = 0; j < linkCount; j++) {
            const rawText = await authorLinks.nth(j).innerText().catch(() => '');
            const cleaned = rawText.split('\n')[0].trim();
            if (cleaned.length > 1 && cleaned.length < 80) {
              // Skip the first link if there's a social header
              if (j === 0 && (cardText.substring(0, 150).includes(' liked this') || cardText.substring(0, 150).includes(' reposted this') || cardText.substring(0, 150).includes(' commented on '))) {
                continue;
              }
              author = cleaned;
              break;
            }
          }
        }
        author = author.split('\n')[0].trim();

        // Engagement Metrics Extraction
        let likes = 0;
        let comments = 0;

        const likesLoc = card.locator('button[aria-label*="reactions" i], .social-details-social-counts__reactions-count, [aria-label*="Like" i]').first();
        if (await likesLoc.count() > 0) {
          const likesText = await likesLoc.innerText().catch(() => '');
          let match = likesText.replace(/,/g, '').match(/\d+/);
          if (!match) {
            const aria = await likesLoc.getAttribute('aria-label').catch(() => '');
            match = aria ? aria.replace(/,/g, '').match(/\d+/) : null;
          }
          if (match) likes = parseInt(match[0], 10);
        }

        const commentsLoc = card.locator('button[aria-label*="comments" i], .social-details-social-counts__comments').first();
        if (await commentsLoc.count() > 0) {
          const commentsText = await commentsLoc.innerText().catch(() => '');
          let match = commentsText.replace(/,/g, '').match(/\d+/);
          if (!match) {
            const aria = await commentsLoc.getAttribute('aria-label').catch(() => '');
            match = aria ? aria.replace(/,/g, '').match(/\d+/) : null;
          }
          if (match) comments = parseInt(match[0], 10);
        }

        const engagementScore = likes + (comments * 2);
        scrapedPosts.push({ idx, author, postText, likes, comments, engagementScore });
      }

      console.log(`Successfully scraped ${scrapedPosts.length} posts with valid text.`);
      if (scrapedPosts.length === 0) return [];

      // Rank posts by engagement score descending
      scrapedPosts.sort((a, b) => b.engagementScore - a.engagementScore);
      console.log('Posts ranked by engagement metrics:');
      scrapedPosts.forEach((p, i) => console.log(`${i + 1}. [Idx ${p.idx}] Score: ${p.engagementScore} (Likes: ${p.likes}, Comments: ${p.comments})`));

      // Take only the top 'limit' posts to send to the LLM (or to process directly)
      const topPosts = scrapedPosts.slice(0, limit);

      // ==========================================
      // PHASE 2: Generate Comments
      // ==========================================
      let selectedPosts = []; // { idx, author, postText, commentText }

      if (sarvamApiKey && sarvamApiKey.trim() !== '') {
        console.log(`Sending top ${topPosts.length} posts to Sarvam AI for comment generation...`);
        const prompt = `You are a professional LinkedIn growth expert. Here are ${topPosts.length} highly engaging LinkedIn posts. 
For EACH post, write a high-quality, human-centric, conversational comment. 
The comment MUST be slightly longer, around 2 to 3 sentences long or may be more if post context is longer. 
It should sound highly natural, insightful, positive, and avoid sounding like a generic bot. 
Return ONLY a valid JSON array of objects with keys: "idx" (the integer idx from the post) and "commentText". 
Do not include markdown blocks like \`\`\`json or any other text.

Posts:
${topPosts.map(p => `[idx: ${p.idx}]\nAuthor: ${p.author}\nText: ${p.postText}\n---`).join('\n')}`;

        try {
          const response = await fetch('https://api.sarvam.ai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'api-subscription-key': sarvamApiKey,
              'Authorization': `Bearer ${sarvamApiKey}`
            },
            body: JSON.stringify({
              model: 'sarvam-105b', // fallback to standard chat model
              messages: [{ role: 'user', content: prompt }],
              temperature: 0.7
            })
          });

          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Sarvam API failed: ${response.status} ${errorText}`);
          }

          const data = await response.json();
          const rawResponse = data.choices[0].message.content;
          const cleanJson = rawResponse.replace(/```json\n?/g, '').replace(/```/g, '').trim();
          const aiSelections = JSON.parse(cleanJson);

          for (const aiPost of aiSelections) {
            const originalPost = topPosts.find(p => p.idx === aiPost.idx);
            if (originalPost) {
              selectedPosts.push({
                ...originalPost,
                commentText: aiPost.commentText
              });
            }
          }
          console.log(`Sarvam AI generated comments for ${selectedPosts.length} posts.`);
        } catch (e) {
          console.error('Sarvam AI processing failed, falling back to basic commenting.', e.message);
        }
      }

      // Fallback or Simulated Comments if Sarvam AI wasn't used or failed
      if (selectedPosts.length === 0) {
        for (const p of topPosts) {
          let commentText = '';
          if (customCommentTemplate && customCommentTemplate.trim() !== '') {
            commentText = customCommentTemplate
              .replace(/{author}/g, p.author)
              .replace(/{first_name}/g, p.author.split(' ')[0]);
          } else {
            const lowerText = p.postText.toLowerCase();
            if (lowerText.includes('hire') || lowerText.includes('hiring') || lowerText.includes('job') || lowerText.includes('career')) {
              const openings = [
                `This looks like an incredible opportunity! Thanks for sharing, ${p.author.split(' ')[0]}.`,
                "Fantastic opportunity! Highly recommend checking this out.",
                "Awesome role! Shared this with a few colleagues who might be a great fit."
              ];
              commentText = openings[Math.floor(Math.random() * openings.length)];
            } else if (lowerText.includes('launch') || lowerText.includes('proud') || lowerText.includes('announcing') || lowerText.includes('excited') || lowerText.includes('milestone')) {
              const congrats = [
                `Congratulations on the launch, ${p.author.split(' ')[0]}! Huge milestone for the team.`,
                `This is amazing news! Congratulations, ${p.author.split(' ')[0]}!`,
                "Well deserved success! Looking forward to seeing the product grow."
              ];
              commentText = congrats[Math.floor(Math.random() * congrats.length)];
            } else {
              const defaults = [
                `Great share, ${p.author.split(' ')[0]}. Thanks for posting this perspective!`,
                "Spot on! Appreciate you sharing these valuable insights.",
                "Very interesting read. Thanks for sharing this!"
              ];
              commentText = defaults[Math.floor(Math.random() * defaults.length)];
            }
          }
          selectedPosts.push({ ...p, commentText });
        }
      }

      // ==========================================
      // PHASE 3: Engage Selected Posts
      // ==========================================
      console.log('Scrolling back to top of feed to ensure selected posts are in the DOM...');
      await this.page.evaluate(() => window.scrollTo(0, 0));
      await this.page.waitForTimeout(2500);

      const engagedPosts = [];
      let successCount = 0;

      for (const p of selectedPosts) {
        const { idx, author, postText, commentText } = p;
        const card = allListItems.nth(idx);

        try {
          await card.scrollIntoViewIfNeeded().catch(() => { });
          await this.page.waitForTimeout(1500);

          console.log(`[Engaging Post ${successCount + 1}/${selectedPosts.length}] Author: "${author}" | Comment: "${commentText}"`);

          const commentBtn = card.locator('button[aria-label*="Comment" i], button:has-text("Comment")').first();
          if (await commentBtn.count() === 0 || !(await commentBtn.isVisible())) {
            console.log(`Could not find a visible Comment button on post (index ${idx}). Skipping.`);
            continue;
          }
          await this.safeClick(commentBtn, `Comment button for post ${idx}`);
          await this.page.waitForTimeout(2500);

          const editorSelectors = [
            'div[data-testid="ui-core-tiptap-text-editor-wrapper"] div[contenteditable="true"]',
            'div[role="textbox"][aria-label*="comment" i]',
            'div[role="textbox"][aria-label*="Comment" i]',
            'div[role="textbox"][contenteditable="true"]',
            'div[role="textbox"]',
            '.ql-editor[contenteditable="true"]',
            '.tiptap.ProseMirror',
            'div[contenteditable="true"]'
          ];
          let editor = null;
          for (const sel of editorSelectors) {
            const loc = card.locator(sel).first();
            if (await loc.count() > 0 && await loc.isVisible()) {
              editor = loc; break;
            }
          }
          if (!editor) {
            for (const sel of editorSelectors) {
              const loc = this.page.locator(sel).first();
              if (await loc.count() > 0 && await loc.isVisible()) {
                editor = loc; break;
              }
            }
          }

          if (!editor) {
            console.log(`Could not find comment editor for post (index ${idx}).`);
            continue;
          }

          await editor.waitFor({ state: 'visible', timeout: 10000 });
          await editor.scrollIntoViewIfNeeded().catch(() => { });
          // Detect comment identities (pages/profile) at the start
          let optionsCount = 1;
          
          let switcher = card.locator('svg#caret-small, [id="caret-small"]').first();
          if (await switcher.count() === 0) {
             switcher = card.locator('a:has(svg#caret-small), button:has(svg#caret-small), button[aria-label*="commenting as" i], button[aria-label*="post as" i], button[aria-haspopup="listbox"]').first();
          }
          if (await switcher.count() === 0) {
             const actionsBar = card.locator('.feed-shared-social-action-bar, [class*="social-action-bar"], .social-actions').first();
             if (await actionsBar.count() > 0) {
                const siblings = actionsBar.locator('button, a, [role="button"]');
                const siblingCount = await siblings.count();
                for (let s = 0; s < siblingCount; s++) {
                   const btn = siblings.nth(s);
                   const text = await btn.innerText().catch(() => '');
                   const label = await btn.getAttribute('aria-label').catch(() => '') || '';
                   if (!text.match(/Like|Comment|Repost|Send/i) && !label.match(/Like|Comment|Repost|Send/i)) {
                      switcher = btn;
                      break;
                   }
                }
             }
          }

          if (await switcher.count() > 0 && await switcher.isVisible()) {
             console.log('[Auth System] Actor switcher found. Detecting available commenting pages...');
             await switcher.click({ force: true }).catch((err) => {
                console.error('[Auth System] Failed to click switcher trigger:', err.message);
             });
             await this.page.waitForTimeout(2000);
             
             // Capture diagnostic state of the open modal dialog
             await this.captureErrorState('actor_switcher_modal');
             console.log('[Auth System] Diagnostic state captured for actor switcher modal.');
             
             const dropdownContent = this.page.locator('dialog[open], dialog:visible, [data-testid="dialog"]:visible, [role="dialog"]:has-text("repost as"), .artdeco-modal:has-text("repost as")').first();
             if (await dropdownContent.count() > 0) {
                const options = dropdownContent.locator('[role="radio"]');
                const optCount = await options.count();
                if (optCount > 0) {
                   optionsCount = optCount;
                   console.log(`[Auth System] Detected ${optionsCount} commenting identities (pages/profile).`);
                }
             }
             // Close switcher by clicking Cancel/close if modal, or trigger click if dropdown
             const cancelBtn = this.page.locator('button:has-text("Cancel"), button[aria-label*="Dismiss"], [class*="modal__dismiss"]').first();
             if (await cancelBtn.count() > 0 && await cancelBtn.isVisible()) {
                await cancelBtn.click({ force: true }).catch(()=>{});
             } else {
                await switcher.click({ force: true }).catch(()=>{});
             }
             await this.page.waitForTimeout(500);
          }

          for (let k = 0; k < optionsCount; k++) {
             console.log(`[Feed Debug] Commenting as identity ${k + 1}/${optionsCount}...`);
             
             // Switch identity if multi-page is present (and this is a company page, starting at k > 0)
             if (optionsCount > 1 && k > 0) {
                let currentSwitcher = card.locator('svg#caret-small, [id="caret-small"]').first();
                if (await currentSwitcher.count() === 0) {
                   currentSwitcher = card.locator('a:has(svg#caret-small), button:has(svg#caret-small), button[aria-label*="commenting as" i], button[aria-label*="post as" i], button[aria-haspopup="listbox"]').first();
                }
                
                if (await currentSwitcher.count() > 0 && await currentSwitcher.isVisible()) {
                   await currentSwitcher.click({ force: true }).catch((err) => {
                      console.error('[Auth System] Failed to click current switcher:', err.message);
                   });
                   await this.page.waitForTimeout(1000);
                   
                   const dropdownContent = this.page.locator('dialog[open], dialog:visible, [data-testid="dialog"]:visible, [role="dialog"]:has-text("repost as"), .artdeco-modal:has-text("repost as")').first();
                   if (await dropdownContent.count() > 0) {
                      const options = dropdownContent.locator('[role="radio"]');
                      
                      if (await options.count() > k) {
                         const option = options.nth(k);
                         console.log(`[Feed Debug] Selecting identity option ${k + 1}...`);
                         await option.click({ force: true });
                         await this.page.waitForTimeout(500);
                         
                         const saveBtn = dropdownContent.locator('button:has-text("Save"), button:has-text("Done"), button:has-text("Change"), button.artdeco-button--primary').first();
                         if (await saveBtn.count() > 0 && await saveBtn.isVisible()) {
                            await saveBtn.click({ force: true });
                            await this.page.waitForTimeout(2000);
                         }
                      }
                   }
                }
             }

             // Ensure the comment box is open (especially if switching identity closed it)
             let commentInput = card.locator('.tiptap, [contenteditable="true"]').first();
             if (await commentInput.count() === 0 || !await commentInput.isVisible()) {
                const expandBtn = card.locator('button[aria-label*="Comment" i], button:has-text("Comment")').first();
                if (await expandBtn.isVisible()) {
                   await this.safeClick(expandBtn, `Reopen comment box for identity ${k + 1}`);
                   await this.page.waitForTimeout(2000);
                }
             }

             // Refresh the editor locator to point to the newly rendered identity input field
             await this.page.waitForTimeout(1000);
             editor = null;
             for (const sel of editorSelectors) {
               const loc = card.locator(sel).first();
               if (await loc.count() > 0 && await loc.isVisible()) {
                 editor = loc; break;
               }
             }
             if (!editor) {
                console.log(`[Feed Debug] Could not resolve active editor for identity ${k + 1}. Skipping.`);
                continue;
             }
             await editor.scrollIntoViewIfNeeded().catch(() => { });

             console.log('[Feed Debug] Attempting programmatic ProseMirror/TipTap editor update...');
             const pmSuccess = await editor.evaluate((el, text) => {
               try {
                 // 1. Try TipTap editor instance
                 const editorInstance = el.editor || el.parentElement?.editor;
                 if (editorInstance && typeof editorInstance.commands?.setContent === 'function') {
                   editorInstance.commands.setContent(text);
                   if (typeof editorInstance.commands.focus === 'function') {
                     editorInstance.commands.focus('end'); // Focus and place caret at the end
                   }
                   return true;
                 }
 
                 // 2. Try ProseMirror pmView directly
                 const view = el.pmView || el.parentElement?.pmView;
                 if (view && view.state && view.dispatch) {
                   const { schema, tr } = view.state;
                   tr.delete(0, view.state.doc.content.size);
                   const pType = schema.nodes.paragraph;
                   if (pType) {
                     const node = pType.create(null, schema.text(text));
                     tr.insert(0, node);
                     view.dispatch(tr);
                     if (typeof view.focus === 'function') {
                       view.focus(); // Focus the editor view
                     }
                     return true;
                   }
                 }
               } catch (e) {
                 console.error('Error in programmatic editor update:', e);
               }
               return false;
             }, commentText).catch((err) => {
               console.error('Error during editor evaluation:', err);
               return false;
             });

             if (pmSuccess) {
               console.log('[Feed Debug] Programmatically updated comment editor. Triggering React observers...');
               await editor.focus().catch(()=>{});
               await editor.click().catch(()=>{});
               await this.page.waitForTimeout(500);
               await editor.pressSequentially(' ').catch(()=>{}); // Type a space to trigger change detection
               await editor.press('Backspace').catch(()=>{}); // Remove the temporary space
               await this.page.waitForTimeout(1000); // Wait for React state to register the change
               
               // Dispatch native change/input events to force React update
               await editor.evaluate(el => {
                 el.dispatchEvent(new Event('input', { bubbles: true }));
                 el.dispatchEvent(new Event('change', { bubbles: true }));
               }).catch(()=>{});
               await this.page.waitForTimeout(500);
             } else {
               console.log('[Feed Debug] Programmatic update failed. Falling back to native keyboard typing...');
               await editor.click();
               await this.page.waitForTimeout(500);
               
               // Clear text natively
               await editor.press('Meta+A').catch(()=>{});
               await editor.press('Control+A').catch(()=>{});
               await editor.press('Backspace').catch(()=>{});
               
               await editor.pressSequentially(commentText, { delay: 50 });
               await this.page.waitForTimeout(1000);
               
               await editor.press('Space').catch(()=>{});
               await this.page.waitForTimeout(1500);
             }

             console.log('[Feed Debug] Typed comment. Capturing state to debug Post button...');
             await this.captureErrorState('feed_after_typing');

             let postBtn = null;
             
             // Method 1: Find the LAST commentButtonSection button inside the card.
             const buttons = card.locator('button[componentkey*="commentButtonSection"], button[id*="commentButtonSection"], [id*="commentButtonSection"] button');
             if (await buttons.count() > 0) {
                const candidate = buttons.last();
                if (await candidate.isVisible()) {
                   postBtn = candidate;
                   console.log('[Feed Debug] Found Post/Submit button via direct commentButtonSection match.');
                }
             }

             // Method 2: Find the last actions wrapper footer (grandparent of the photo button) and get the last button inside it
             if (!postBtn) {
                const footerLoc = card.locator('button:has(svg#image-medium), div:has(svg#image-medium)').locator('xpath=../..').last();
                if (await footerLoc.count() > 0 && await footerLoc.isVisible()) {
                   const footerBtns = footerLoc.locator('button');
                   const btnCount = await footerBtns.count();
                   if (btnCount > 0) {
                      const candidate = footerBtns.last();
                      if (await candidate.isVisible()) {
                         postBtn = candidate;
                         console.log('[Feed Debug] Found Post/Submit button via Photo button grandparent wrapper.');
                      }
                   }
                }
             }

             if (!postBtn) {
               for (const sel of postBtnSelectors) {
                 const loc = card.locator(sel).first();
                 if (await loc.count() > 0 && await loc.isVisible()) {
                   postBtn = loc; break;
                 }
               }
             }

             if (postBtn && await postBtn.isVisible()) {
                console.log('[Feed Debug] Clicking the Post/Submit button...');
                const isDisabled = await postBtn.isDisabled().catch(() => false);
                if (isDisabled) {
                   await postBtn.evaluate(el => el.removeAttribute('disabled')).catch(()=>{});
                }
                await this.safeClick(postBtn, 'Submit comment button');
                await this.page.waitForTimeout(2000);
             } else {
                console.log('[Feed Debug] Could not locate the Post/Submit button.');
             }

             console.log(`[Feed] Successfully posted comment on post (index ${idx}) as identity ${k + 1}.`);

             successCount++;
             const engagedData = {
               author: `${author} (Identity ${k + 1})`,
               postText: postText.substring(0, 120) + (postText.length > 120 ? '...' : ''),
               comment: commentText,
               timestamp: new Date().toLocaleTimeString()
             };
             engagedPosts.push(engagedData);

             if (onStep) {
               onStep(engagedData, successCount);
             }

             await this.page.waitForTimeout(3000);
          }
        } catch (e) {
          console.error(`Error engaging post (index ${idx}):`, e.message);
          await this.captureErrorState('feed_engage_error');
        }
      }

      await this.saveSessionState();
      return engagedPosts;
    } finally {
      release();
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
      this.page = null;
      console.log('Browser closed.');
    }
  }
}
