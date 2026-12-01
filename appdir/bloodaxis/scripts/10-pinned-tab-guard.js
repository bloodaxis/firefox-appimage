// Pinned Tab Guard
//
// Pinned tabs ignore the normal ways of closing a tab: Ctrl+W / Ctrl+F4,
// middle click, "Close Tab" in the tab context menu, the File menu, the
// all-tabs list and extensions. Closing the window or quitting Firefox is
// unaffected (those never close tabs one by one), and so is moving a pinned
// tab to another window.
//
// Ways to close a pinned tab on purpose:
//   - "Close Pinned Tab" in the tab context menu (right below "Close Tab")
//   - unpin it, then close it normally
//
// Runs once per browser window with the window as its global.
(function () {
  "use strict";
  if (window.BxPinnedTabGuard) {
    return;
  }

  const MENU_ITEM_ID = "bx_context_closePinnedTab";
  const DYNAMIC_ATTR = "bx-dynamic";

  /** Tabs the user asked to close through our own menu item. */
  const forced = new WeakSet();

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
      !forced.has(tab) &&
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

  function contextTabs() {
    const tabs = TabContextMenu.contextTabs?.length
      ? TabContextMenu.contextTabs
      : [TabContextMenu.contextTab];
    return tabs.filter(Boolean);
  }

  function closePinnedTabs(tabs) {
    const pinned = tabs.filter(tab => tab.pinned && !tab.closing);
    if (!pinned.length) {
      return;
    }
    for (const tab of pinned) {
      forced.add(tab);
    }
    if (pinned.length == 1) {
      gBrowser.removeTab(pinned[0], { animate: true });
    } else {
      gBrowser.removeTabs(pinned);
    }
  }

  // Context menu item. Firefox lays the tab context menu out from a fixed
  // list and refuses to arrange it if it finds an unlisted item, unless the
  // item matches one of its "dynamic" selectors, so register ours first.
  const menu = document.getElementById("tabContextMenu");
  if (menu) {
    if (
      Array.isArray(TabContextMenu.DYNAMIC_MENU_ITEM_SELECTORS) &&
      !TabContextMenu.DYNAMIC_MENU_ITEM_SELECTORS.includes(`[${DYNAMIC_ATTR}]`)
    ) {
      TabContextMenu.DYNAMIC_MENU_ITEM_SELECTORS.push(`[${DYNAMIC_ATTR}]`);
    }

    const item = document.createXULElement("menuitem");
    item.id = MENU_ITEM_ID;
    item.setAttribute(DYNAMIC_ATTR, "true");
    item.setAttribute("label", "Close Pinned Tab");
    item.setAttribute("accesskey", "P");
    item.hidden = true;
    item.addEventListener("command", () => closePinnedTabs(contextTabs()));
    menu.appendChild(item);

    // Firefox's own popupshowing listener on this menu was added at window
    // creation, so this one runs after it and sees the updated context tabs.
    menu.addEventListener("popupshowing", event => {
      if (event.target !== menu) {
        return;
      }
      const tabs = contextTabs();
      const pinned = tabs.filter(tab => tab.pinned);

      item.hidden = pinned.length == 0;
      item.setAttribute(
        "label",
        pinned.length > 1
          ? `Close ${pinned.length} Pinned Tabs`
          : "Close Pinned Tab"
      );

      const closeTab = document.getElementById("context_closeTab");
      if (closeTab) {
        // Keep the item right below "Close Tab" wherever the layout put it.
        if (closeTab.nextElementSibling !== item) {
          closeTab.after(item);
        }
        // "Close Tab" would do nothing when every selected tab is pinned.
        closeTab.disabled = tabs.length > 0 && pinned.length == tabs.length;
      }
    });
  }

  window.BxPinnedTabGuard = {
    closePinnedTabs,
    isProtected,
    menuItemId: MENU_ITEM_ID,
  };
})();
