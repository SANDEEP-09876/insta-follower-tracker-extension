# insta-follower-tracker-extension
A privacy-focused Chrome Extension to track Instagram unfollowers, find who doesn't follow you back, and monitor mutual connections safely using local browser storage and Manifest V3.
# 📸 Instagram Follower Tracker (Chrome Extension)

A lightweight, privacy-focused Chrome Extension designed to track your Instagram follower network. It safely identifies who unfollowed you, who isn't following you back, and your mutual connections without requiring your Instagram password or sending your data to external servers.

---

## ✨ Features

* **Unfollower Detection:** Automatically detects who unfollowed you by comparing your current network state against your last local snapshot.
* **Not Following Back:** Instantly lists accounts that you follow, but who do not follow you back.
* **Mutual Connections:** View the loyal accounts that share a mutual follow with you.
* **Native Instagram UI Aesthetic:** A premium, dark-mode dashboard tailored to look seamlessly like an official Meta tool.
* **Anti-Ban Evasion Engine:** Implements smart, randomized human-like scrolling delays (2.5s–4.5s) to strictly adhere to Instagram's rate limits and keep your account safe.
* **100% Privacy First:** Your data never leaves your computer. All processing happens locally in your browser using `chrome.storage.local`.

---

## 🛠️ Project Structure

The project consists of 4 lightweight files, removing the need for heavy Node.js or Webpack compilers:

```text
├── manifest.json       # Extension configuration & permission management (Manifest V3)
├── popup.html          # Clean, premium dark-mode dashboard layout
├── popup.js            # Analytical engine (handles list comparison & local storage)
└── content.js          # Automation engine (handles safe, human-like DOM scrolling)
