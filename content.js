/* ============================================
   FOLLOWER TRACKER — Content Script (Scraper Engine)
   Injected into the active Instagram tab by popup.js
   Extracts followers & following lists from the IG DOM
   ============================================ */

(async function () {
  'use strict';

  // ── Utility: Send status back to popup ──────────────
  function sendStatus(status, payload = {}) {
    chrome.runtime.sendMessage({ type: 'SCAN_STATUS', status, ...payload });
  }

  // ── Utility: Randomized delay to evade rate limits ──
  // Returns a promise that resolves after a random delay
  // between minMs and maxMs (default 2.5s – 4.5s)
  function randomDelay(minMs = 2500, maxMs = 4500) {
    const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ── Utility: Sleep for a fixed duration ─────────────
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ── Utility: Wait for a DOM element to appear ───────
  function waitForSelector(selector, root = document, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const existing = root.querySelector(selector);
      if (existing) return resolve(existing);

      const observer = new MutationObserver(() => {
        const el = root.querySelector(selector);
        if (el) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(el);
        }
      });

      observer.observe(root === document ? document.body : root, {
        childList: true,
        subtree: true,
      });

      const timer = setTimeout(() => {
        observer.disconnect();
        reject(new Error(`Timed out waiting for selector: "${selector}"`));
      }, timeout);
    });
  }

  // ── Locate the scrollable container inside a dialog ─
  // Instagram renders its followers/following list inside
  // a scrollable <div> nested within a role="dialog" element.
  function findScrollableContainer(dialog) {
    const allDivs = dialog.querySelectorAll('div');
    let bestCandidate = null;
    let maxScrollHeight = 0;

    for (const div of allDivs) {
      const style = window.getComputedStyle(div);
      const overflowY = style.overflowY;

      if (overflowY === 'auto' || overflowY === 'scroll') {
        if (div.scrollHeight > div.clientHeight && div.scrollHeight > maxScrollHeight) {
          bestCandidate = div;
          maxScrollHeight = div.scrollHeight;
        }
      }
    }

    return bestCandidate;
  }

  // ── Extract usernames from all <a> tags in a container
  // Filters out known non-user hrefs (explore, accounts, etc.)
  function extractUsernames(container) {
    const EXCLUDED = new Set([
      'explore', 'accounts', 'p', 'reel', 'reels', 'stories',
      'direct', 'about', 'legal', 'privacy', 'terms', 'help',
      'nametag', 'settings', 'archive', 'activity', 'saved',
    ]);

    const usernameSet = new Set();
    const links = container.querySelectorAll('a[href]');

    for (const link of links) {
      const href = link.getAttribute('href');
      // Match hrefs like "/username/" but not "/explore/" or "/p/abc123/"
      const match = href.match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
      if (match) {
        const name = match[1];
        if (!EXCLUDED.has(name.toLowerCase())) {
          usernameSet.add(name);
        }
      }
    }

    return usernameSet;
  }

  // ── Close the currently open dialog ─────────────────
  function closeDialog() {
    // Method 1: Find the close button (SVG "x" inside button)
    const dialog = document.querySelector('div[role="dialog"]');
    if (dialog) {
      // Instagram's close button is typically the first button
      // or a button containing an SVG with a specific path
      const buttons = dialog.querySelectorAll('button');
      for (const btn of buttons) {
        const svg = btn.querySelector('svg');
        if (svg) {
          const label = btn.getAttribute('aria-label') || '';
          if (label.toLowerCase() === 'close' || btn.closest('[role="dialog"]') === dialog) {
            btn.click();
            return;
          }
        }
      }
    }

    // Method 2: Press Escape key
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
      })
    );
  }

  // ── Core: Scrape a modal list (followers or following) ──
  async function scrapeList(listType) {
    sendStatus('progress', { message: `Opening ${listType} list...` });

    // ── Step 1: Find and click the correct link ──
    // On an IG profile page, followers/following are <a> tags
    // whose href contains "/<username>/followers/" or "/<username>/following/"
    let targetLink = null;
    const allLinks = document.querySelectorAll('a[href]');

    for (const link of allLinks) {
      const href = link.getAttribute('href') || '';
      if (href.includes(`/${listType}/`) || href.endsWith(`/${listType}`)) {
        targetLink = link;
        break;
      }
    }

    // Fallback: search by visible text
    if (!targetLink) {
      const allAnchors = document.querySelectorAll('a');
      for (const anchor of allAnchors) {
        const text = anchor.textContent.toLowerCase().trim();
        if (text.includes(listType.replace('/', ''))) {
          targetLink = anchor;
          break;
        }
      }
    }

    if (!targetLink) {
      throw new Error(
        `Could not find the "${listType}" link. ` +
        'Make sure you are on an Instagram profile page.'
      );
    }

    // Click to open the modal
    targetLink.click();
    await randomDelay(1500, 2500);

    // ── Step 2: Wait for the dialog to appear ──
    let dialog;
    try {
      dialog = await waitForSelector('div[role="dialog"]');
    } catch {
      throw new Error(
        `The ${listType} modal did not open. ` +
        'Instagram may have changed its layout, or the profile may be private.'
      );
    }

    await sleep(1500);

    // ── Step 3: Find the scrollable container ──
    const scrollable = findScrollableContainer(dialog);
    if (!scrollable) {
      throw new Error(
        `Could not find the scrollable area inside the ${listType} modal.`
      );
    }

    // ── Step 4: Scroll loop with rate-limit evasion ──
    // We scroll to the bottom, wait a random 2.5–4.5s,
    // then check if new users loaded. Stop after several
    // consecutive rounds with no new data.
    let previousCount = 0;
    let staleRounds = 0;
    const MAX_STALE = 5;
    let totalScrolls = 0;

    sendStatus('progress', {
      message: `Scrolling through ${listType}... (0 loaded)`,
    });

    while (staleRounds < MAX_STALE) {
      // Scroll to the absolute bottom
      scrollable.scrollTop = scrollable.scrollHeight;
      totalScrolls++;

      // CRITICAL: Random delay between 2.5s–4.5s to avoid detection
      await randomDelay(2500, 4500);

      // Count how many usernames we've seen so far
      const currentUsernames = extractUsernames(dialog);
      const currentCount = currentUsernames.size;

      sendStatus('progress', {
        message: `Loading ${listType}... (${currentCount} found, scroll #${totalScrolls})`,
      });

      if (currentCount === previousCount) {
        staleRounds++;
      } else {
        staleRounds = 0;
        previousCount = currentCount;
      }
    }

    // ── Step 5: Final extraction ──
    const finalUsernames = Array.from(extractUsernames(dialog));

    sendStatus('progress', {
      message: `Finished ${listType}: ${finalUsernames.length} accounts extracted.`,
    });

    // ── Step 6: Close the modal ──
    closeDialog();
    await sleep(1000);

    // Wait for dialog to fully close
    await randomDelay(800, 1500);

    return finalUsernames;
  }

  // ── ─────────────────────────────────────────────────
  //    MAIN EXECUTION
  // ── ─────────────────────────────────────────────────
  try {
    // ── Validation ──
    if (!window.location.hostname.includes('instagram.com')) {
      throw new Error(
        'This extension only works on Instagram. ' +
        'Please navigate to instagram.com first.'
      );
    }

    // Extract the profile username from the URL path
    const pathSegments = window.location.pathname.split('/').filter(Boolean);

    // Must be on a user profile (e.g. /username, not /explore, /direct, etc.)
    const NON_PROFILE_PATHS = [
      'explore', 'direct', 'accounts', 'reels', 'stories',
      'p', 'reel', 'settings', 'nametag', 'about',
    ];

    if (
      pathSegments.length === 0 ||
      NON_PROFILE_PATHS.includes(pathSegments[0])
    ) {
      throw new Error(
        'Please navigate to your Instagram profile page first.\n' +
        'Example: https://www.instagram.com/yourusername/'
      );
    }

    const profileUsername = pathSegments[0];

    sendStatus('started', {
      username: profileUsername,
      message: 'Scan started. Extracting data from Instagram...',
    });

    // ── Scrape Followers ──
    sendStatus('progress', {
      message: 'Preparing to extract followers...',
      phase: 'followers',
    });
    const followers = await scrapeList('followers');

    // Brief pause between the two scrapes
    await randomDelay(2000, 3500);

    // ── Scrape Following ──
    sendStatus('progress', {
      message: 'Preparing to extract following...',
      phase: 'following',
    });
    const following = await scrapeList('following');

    // ── Send completed data back to popup.js ──
    chrome.runtime.sendMessage({
      type: 'SCAN_COMPLETE',
      data: {
        username: profileUsername,
        followers: followers,
        following: following,
        followersCount: followers.length,
        followingCount: following.length,
        scannedAt: Date.now(),
      },
    });

  } catch (error) {
    console.error('[Follower Tracker] Scan error:', error);
    chrome.runtime.sendMessage({
      type: 'SCAN_ERROR',
      error: error.message || 'An unknown error occurred during scanning.',
    });
  }
})();
