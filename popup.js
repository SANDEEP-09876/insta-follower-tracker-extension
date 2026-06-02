/* ============================================
   FOLLOWER TRACKER — Popup JS (The Brain)
   ─ Injects content.js into active IG tab
   ─ Listens for scan results from content script
   ─ Compares snapshots via chrome.storage.local
   ─ Renders lists, stats, and manages all UI state
   ============================================ */

(function () {
  'use strict';

  // ── DOM References ────────────────────────────────
  const $scanBtn        = document.getElementById('scanBtn');
  const $profileUsername = document.getElementById('profileUsername');
  const $statusDot      = document.getElementById('statusDot');
  const $statusText     = document.getElementById('statusText');
  const $followersCount = document.getElementById('followersCount');
  const $followingCount = document.getElementById('followingCount');
  const $unfollowersCount = document.getElementById('unfollowersCount');
  const $lastScanned    = document.getElementById('lastScanned');
  const $loadingState   = document.getElementById('loadingState');
  const $loadingTitle   = document.getElementById('loadingTitle');
  const $loadingMessage = document.getElementById('loadingMessage');
  const $listContainer  = document.getElementById('listContainer');
  const $emptyState     = document.getElementById('emptyState');
  const $userList       = document.getElementById('userList');
  const $errorToast     = document.getElementById('errorToast');
  const $errorMessage   = document.getElementById('errorMessage');
  const $tabBtns        = document.querySelectorAll('.tab-btn');
  const $tabCountUnfollowers  = document.getElementById('tabCountUnfollowers');
  const $tabCountNotFollowing = document.getElementById('tabCountNotFollowing');
  const $tabCountMutuals      = document.getElementById('tabCountMutuals');

  // ── State ─────────────────────────────────────────
  let currentTab   = 'unfollowers';
  let isScanning   = false;
  let resultsData  = null;  // Holds the computed results for display

  // ── SVG Templates ─────────────────────────────────
  const USER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;

  // ── Helpers ───────────────────────────────────────
  function formatNumber(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 10000)   return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return n.toLocaleString();
  }

  function formatTimestamp(ts) {
    const d = new Date(ts);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();

    let h = d.getHours();
    const m = d.getMinutes().toString().padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const time = `${h}:${m} ${ampm}`;

    if (isToday) return `today at ${time}`;

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return `yesterday at ${time}`;

    return `${d.toLocaleDateString()} at ${time}`;
  }

  // ── UI State Management ───────────────────────────

  function setLoadingState(active, message) {
    isScanning = active;

    if (active) {
      $scanBtn.textContent = 'Scanning...';
      $scanBtn.classList.add('scan-btn--scanning');
      $statusDot.classList.add('profile-status__dot--scanning');
      $statusDot.classList.remove('profile-status__dot--error');
      $statusText.textContent = 'Scanning...';
      $listContainer.classList.add('hidden');
      $errorToast.classList.add('hidden');
      $loadingState.classList.add('loading-state--visible');
      $loadingTitle.textContent = message || 'Extracting data from Instagram...';
      $loadingMessage.textContent = 'Do not close this window.';
    } else {
      $scanBtn.textContent = 'Start New Scan';
      $scanBtn.classList.remove('scan-btn--scanning');
      $statusDot.classList.remove('profile-status__dot--scanning');
      $loadingState.classList.remove('loading-state--visible');
      $listContainer.classList.remove('hidden');
    }
  }

  function showError(message) {
    isScanning = false;
    $scanBtn.textContent = 'Start New Scan';
    $scanBtn.classList.remove('scan-btn--scanning');
    $statusDot.classList.remove('profile-status__dot--scanning');
    $statusDot.classList.add('profile-status__dot--error');
    $statusText.textContent = 'Scan failed';
    $loadingState.classList.remove('loading-state--visible');
    $listContainer.classList.remove('hidden');

    $errorMessage.textContent = message;
    $errorToast.classList.remove('hidden');

    // Auto-hide error after 8 seconds
    setTimeout(() => {
      $errorToast.classList.add('hidden');
      $statusDot.classList.remove('profile-status__dot--error');
      $statusText.textContent = resultsData ? 'Scan complete' : 'Ready to scan';
    }, 8000);
  }

  function updateLoadingProgress(message) {
    if ($loadingMessage) {
      $loadingMessage.textContent = message;
    }
  }

  // ── Render Functions ──────────────────────────────

  function getButtonForTab(tab) {
    switch (tab) {
      case 'unfollowers':
        return { label: 'View', className: 'action-btn action-btn--view' };
      case 'notFollowingBack':
        return { label: 'Unfollow', className: 'action-btn action-btn--unfollow' };
      case 'mutuals':
        return { label: 'Following', className: 'action-btn action-btn--following' };
      default:
        return { label: 'View', className: 'action-btn action-btn--view' };
    }
  }

  function getDataForTab(tab) {
    if (!resultsData) return [];
    switch (tab) {
      case 'unfollowers':      return resultsData.unfollowers || [];
      case 'notFollowingBack': return resultsData.notFollowingBack || [];
      case 'mutuals':          return resultsData.mutuals || [];
      default: return [];
    }
  }

  function renderList(tab) {
    const data = getDataForTab(tab);
    const btn  = getButtonForTab(tab);

    if (!data.length) {
      $userList.classList.add('hidden');
      $emptyState.classList.remove('hidden');

      // Customize empty state text per tab
      const titleEl = $emptyState.querySelector('.empty-state__title');
      const textEl  = $emptyState.querySelector('.empty-state__text');

      if (resultsData) {
        switch (tab) {
          case 'unfollowers':
            titleEl.textContent = 'No unfollowers detected';
            textEl.innerHTML = 'Everyone from your last scan<br>is still following you. 🎉';
            break;
          case 'notFollowingBack':
            titleEl.textContent = 'Everyone follows you back';
            textEl.innerHTML = 'All the accounts you follow<br>are following you back.';
            break;
          case 'mutuals':
            titleEl.textContent = 'No mutual followers';
            textEl.innerHTML = 'Scan again to find accounts<br>that follow each other.';
            break;
        }
      }
      return;
    }

    $emptyState.classList.add('hidden');
    $userList.classList.remove('hidden');

    // Build list items — usernames are strings (no fullName from scraping)
    $userList.innerHTML = data
      .map((username, i) => {
        const displayName = typeof username === 'object' ? username.username : username;
        return `
        <li class="user-item" style="animation-delay: ${Math.min(i, 15) * 0.025}s">
          <div class="user-item__avatar">${USER_SVG}</div>
          <div class="user-item__info">
            <span class="user-item__username">${escapeHTML(displayName)}</span>
            <span class="user-item__fullname">@${escapeHTML(displayName)}</span>
          </div>
          <button class="${btn.className}" data-username="${escapeHTML(displayName)}">${btn.label}</button>
        </li>`;
      })
      .join('');
  }

  function renderResults(data) {
    resultsData = data;

    // Update stats
    $followersCount.textContent   = formatNumber(data.followersCount);
    $followingCount.textContent   = formatNumber(data.followingCount);
    $unfollowersCount.textContent = formatNumber(data.unfollowers.length);

    // Update profile
    $profileUsername.textContent = `@${data.username}`;
    $statusText.textContent = 'Scan complete';

    // Tab counts
    $tabCountUnfollowers.textContent  = ` ${data.unfollowers.length}`;
    $tabCountNotFollowing.textContent = ` ${data.notFollowingBack.length}`;
    $tabCountMutuals.textContent      = ` ${data.mutuals.length}`;

    // Last scanned
    $lastScanned.textContent = `Last scanned: ${formatTimestamp(data.scannedAt)}`;
    $lastScanned.classList.remove('hidden');

    // Render current tab
    renderList(currentTab);
  }

  function escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ── Tab Switching ─────────────────────────────────

  function switchTab(tab) {
    currentTab = tab;
    $tabBtns.forEach((btn) => {
      btn.classList.toggle('tab-btn--active', btn.dataset.tab === tab);
    });
    if (resultsData) {
      renderList(tab);
    }
  }

  $tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isScanning) return;
      switchTab(btn.dataset.tab);
    });
  });

  // ── Action Button Delegation ──────────────────────

  $userList.addEventListener('click', (e) => {
    const btn = e.target.closest('.action-btn');
    if (!btn) return;

    const username = btn.dataset.username;

    if (btn.classList.contains('action-btn--view')) {
      // Open profile in new tab
      window.open(`https://www.instagram.com/${username}/`, '_blank');
    } else if (btn.classList.contains('action-btn--unfollow')) {
      // Toggle to "Undo" state
      btn.textContent = 'Undo';
      btn.classList.remove('action-btn--unfollow');
      btn.classList.add('action-btn--view');
      btn.style.color = 'var(--red-primary)';
    } else if (btn.textContent === 'Undo') {
      // Toggle back to "Unfollow"
      btn.textContent = 'Unfollow';
      btn.classList.remove('action-btn--view');
      btn.classList.add('action-btn--unfollow');
      btn.style.color = '';
    }
  });

  // ── ─────────────────────────────────────────────────
  //    CORE: Start Scan — Inject content.js
  // ── ─────────────────────────────────────────────────

  async function startScan() {
    if (isScanning) return;

    // Hide any previous error
    $errorToast.classList.add('hidden');

    try {
      // Query the active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab) {
        showError('No active tab found. Please try again.');
        return;
      }

      // Verify the tab is on Instagram
      if (!tab.url || !tab.url.includes('instagram.com')) {
        showError(
          'Please navigate to your Instagram profile first.\n' +
          'Open instagram.com/yourusername and try again.'
        );
        return;
      }

      // Show the loading state
      setLoadingState(true, 'Extracting data from Instagram...');

      // Inject content.js into the active tab
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });

      // content.js will send messages back — we listen below

    } catch (error) {
      console.error('[Follower Tracker] Injection error:', error);

      if (error.message?.includes('Cannot access')) {
        showError(
          'Cannot access this page. Make sure you\'re on ' +
          'instagram.com and not on a system page.'
        );
      } else {
        showError(error.message || 'Failed to start scan. Please try again.');
      }
    }
  }

  $scanBtn.addEventListener('click', startScan);

  // ── ─────────────────────────────────────────────────
  //    CORE: Listen for messages from content.js
  // ── ─────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.type) {
      case 'SCAN_STATUS':
        handleScanStatus(message);
        break;

      case 'SCAN_COMPLETE':
        handleScanComplete(message.data);
        break;

      case 'SCAN_ERROR':
        showError(message.error || 'An error occurred during scanning.');
        break;
    }
  });

  function handleScanStatus(message) {
    // Update the loading UI with live progress
    if (message.message) {
      updateLoadingProgress(message.message);
    }

    // Update status text for started event
    if (message.status === 'started' && message.username) {
      $profileUsername.textContent = `@${message.username}`;
    }
  }

  // ── ─────────────────────────────────────────────────
  //    CORE: Process completed scan results
  // ── ─────────────────────────────────────────────────

  async function handleScanComplete(data) {
    const { username, followers, following, followersCount, followingCount, scannedAt } = data;

    try {
      // ── Fetch previous scan from chrome.storage.local ──
      const stored = await chrome.storage.local.get(['previousScan']);
      const previousScan = stored.previousScan || null;

      // ── Compute "Unfollowers" ──
      // People who were in the PREVIOUS followers list but are NOT
      // in the CURRENT followers list → they unfollowed you.
      let unfollowers = [];
      if (previousScan && previousScan.username === username && previousScan.followers) {
        const currentFollowersSet = new Set(followers);
        unfollowers = previousScan.followers.filter(
          (user) => !currentFollowersSet.has(user)
        );
      }

      // ── Compute "Not Following Back" ──
      // Accounts you follow who do NOT follow you back.
      const followersSet = new Set(followers);
      const notFollowingBack = following.filter(
        (user) => !followersSet.has(user)
      );

      // ── Compute "Mutuals" ──
      // Accounts that are in BOTH your followers and following lists.
      const followingSet = new Set(following);
      const mutuals = followers.filter(
        (user) => followingSet.has(user)
      );

      // ── Save the new snapshot to chrome.storage.local ──
      // This becomes the "previous scan" for next time.
      await chrome.storage.local.set({
        previousScan: {
          username,
          followers,
          following,
          scannedAt,
        },
        lastResults: {
          username,
          followersCount,
          followingCount,
          unfollowers,
          notFollowingBack,
          mutuals,
          scannedAt,
        },
      });

      // ── Update the UI ──
      setLoadingState(false);
      renderResults({
        username,
        followersCount,
        followingCount,
        unfollowers,
        notFollowingBack,
        mutuals,
        scannedAt,
      });

    } catch (error) {
      console.error('[Follower Tracker] Processing error:', error);
      showError('Failed to process scan results. Please try again.');
    }
  }

  // ── ─────────────────────────────────────────────────
  //    INIT: Restore previous results on popup open
  // ── ─────────────────────────────────────────────────

  async function initialize() {
    try {
      const stored = await chrome.storage.local.get(['lastResults']);
      const last = stored.lastResults;

      if (last) {
        resultsData = last;
        renderResults(last);
        $statusText.textContent = 'Scan complete';
      } else {
        $profileUsername.textContent = '@username';
        $statusText.textContent = 'Ready to scan';
      }
    } catch (error) {
      console.error('[Follower Tracker] Init error:', error);
      // Silently fail — just show default state
    }
  }

  // ── Settings Button ───────────────────────────────
  document.getElementById('settingsBtn').addEventListener('click', () => {
    // Future: open settings page
    console.log('[Follower Tracker] Settings clicked');
  });

  // ── Bootstrap ─────────────────────────────────────
  initialize();

})();
