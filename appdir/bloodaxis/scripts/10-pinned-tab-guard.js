// Pinned Tab Guard
//
// Pinned tabs ignore the normal ways of closing a tab: Ctrl+W / Ctrl+F4,
// middle click, "Close Tab" in the tab context menu, the File menu, the
// all-tabs list and extensions. Closing the window or quitting Firefox is
// unaffected (those never close tabs one by one), and so is moving a pinned
// tab to another window.
//
// To close a pinned tab on purpose, unpin it first, then close it normally.
//
// Runs once per browser window with the window as its global.
(function () {
  "use strict";
  if (window.BxPinnedTabGuard) {
    return;
  }

  // Session restore replaces a window's tabs when it restores a session over
  // it; that is not the user closing a tab, so let it through. The stack is
  // only read for a pinned tab that is about to be blocked.
  function calledBySessionStore() {
    return /SessionStore\.sys\.mjs/.test(new Error().stack || "");
  }

  function isProtected(tab) {
    return (
      !!tab &&
      tab.pinned &&
      !tab.closing &&
      !calledBySessionStore()
    );
  }

  // A short outline pulse on the tab, so a blocked close is visibly noticed
  // without any dialog.
  const css = `
    .tabbrowser-tab[bx-close-blocked] > .tab-stack > .tab-background {
      animation: bx-close-blocked 450ms ease-out;
    }
    @keyframes bx-close-blocked {
      from { outline: 2px solid AccentColor; outline-offset: -2px; }
      to { outline: 2px solid transparent; outline-offset: -2px; }
    }`;
  try {
    windowUtils.loadSheetUsingURIString(
      "data:text/css;charset=utf-8," + encodeURIComponent(css),
      windowUtils.AUTHOR_SHEET
    );
  } catch (e) {
    console.error("[bloodaxis] pinned tab guard style:", e);
  }

  function signalBlocked(tab) {
    tab.removeAttribute("bx-close-blocked");
    // Restart the animation when the close is repeated quickly.
    void tab.getBoundingClientRect();
    tab.setAttribute("bx-close-blocked", "true");
    setTimeout(() => tab.removeAttribute("bx-close-blocked"), 500);
  }

  // Every single-tab close in Firefox goes through gBrowser.removeTab, and
  // every multi-tab close through gBrowser.removeTabs (which itself calls
  // removeTab). Moving tabs between windows uses a private path and is not
  // affected. These are per-window instance overrides of the class methods.
  const originalRemoveTab = gBrowser.removeTab;
  const originalRemoveTabs = gBrowser.removeTabs;

  gBrowser.removeTab = function (tab, options) {
    if (isProtected(tab)) {
      signalBlocked(tab);
      return;
    }
    return originalRemoveTab.call(this, tab, options);
  };

  gBrowser.removeTabs = function (tabs, options) {
    const allowed = [];
    for (const tab of Array.from(tabs)) {
      if (isProtected(tab)) {
        signalBlocked(tab);
      } else {
        allowed.push(tab);
      }
    }
    // Filtering first also matters for removeTabs' own shortcut: closing as
    // many tabs as the window has closes the whole window.
    if (!allowed.length) {
      return;
    }
    return originalRemoveTabs.call(this, allowed, options);
  };

  window.BxPinnedTabGuard = { isProtected };
})();
