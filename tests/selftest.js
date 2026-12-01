// Headless self-test for the bundled scripts. Loaded by bloodaxis.cfg only
// when BX_SELFTEST_SCRIPT points at this file; BX_SELFTEST_OUT names the JSON
// result file. Quits Firefox when done.
(function () {
  "use strict";
  if (window.opener || window.BxSelfTestStarted) {
    return; // only the first window runs the test
  }
  window.BxSelfTestStarted = true;

  const out = Services.env.get("BX_SELFTEST_OUT");
  const results = [];
  const ok = (name, pass, detail = "") =>
    results.push({ name, pass: !!pass, detail: String(detail) });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const alive = tab => !!tab && tab.isConnected && !tab.closing;

  // Errors from Firefox's tab context menu layout (an unregistered item makes
  // it refuse to arrange the menu).
  const consoleErrors = [];
  const consoleListener = {
    observe(msg) {
      const text = String(msg.message || msg);
      if (/MenuSectionLayout|bloodaxis/i.test(text)) {
        consoleErrors.push(text);
      }
    },
  };
  Services.console.registerListener(consoleListener);

  // Counts removeTab calls per tab, to prove each path really reached it.
  const calls = new Map();
  const guardedRemoveTab = gBrowser.removeTab;
  gBrowser.removeTab = function (tab, options) {
    calls.set(tab, (calls.get(tab) || 0) + 1);
    return guardedRemoveTab.call(this, tab, options);
  };
  const reached = tab => calls.get(tab) || 0;

  function newTab(pinned) {
    const tab = gBrowser.addTrustedTab("about:blank");
    if (pinned) {
      gBrowser.pinTab(tab);
    }
    return tab;
  }

  async function newWindowFor(fn) {
    const opened = new Promise(resolve => {
      const obs = subject => {
        Services.obs.removeObserver(obs, "browser-delayed-startup-finished");
        resolve(subject);
      };
      Services.obs.addObserver(obs, "browser-delayed-startup-finished");
    });
    fn();
    return opened;
  }

  function mouseAt(tab, type, button) {
    const r = tab.getBoundingClientRect();
    const held = { 0: 1, 1: 4, 2: 2 }[button];
    window.synthesizeMouseEvent(
      type,
      r.left + r.width / 2,
      r.top + r.height / 2,
      {
        button,
        buttons: type == "mouseup" ? 0 : held,
        clickCount: 1,
        modifiers: 0,
      },
      { isDOMEventSynthesized: true, isWidgetEventSynthesized: false }
    );
  }

  async function run() {
    ok("loader ran guard script", !!window.BxPinnedTabGuard);
    ok(
      "tab tear-off into own window disabled",
      Services.prefs.getBoolPref("browser.tabs.allowTabDetach") === false
    );
    ok(
      "window ready (no modal, toolbox shown)",
      !document.documentElement.hasAttribute("window-modal-open") &&
        !gNavToolbox.collapsed,
      `modal=${document.documentElement.hasAttribute("window-modal-open")} toolbox=${gNavToolbox.collapsed} dialogs=${Array.from(document.querySelectorAll("browser, iframe")).map(b => b.getAttribute("src") || b.currentURI?.spec).filter(u => u && /dialog|xhtml/.test(u)).join(",")} tabs=${gBrowser.tabs.length} urls=${gBrowser.browsers.map(b => b.currentURI.spec).join(",")}`
    );
    if (!window.BxPinnedTabGuard) {
      return;
    }

    const pinned = newTab(true);
    const pinned2 = newTab(true);
    const normal = newTab(false);
    gBrowser.selectedTab = pinned;
    await sleep(200);

    // Ctrl+W / Ctrl+F4: Firefox 157 itself already switches to the first
    // unpinned tab instead; still verify the tab survives.
    BrowserCommands.closeTabOrWindow({ ctrlKey: true });
    await sleep(100);
    ok("Ctrl+W keeps pinned tab", alive(pinned));

    // File menu "Close Tab" (no modifier) goes straight to removeCurrentTab.
    gBrowser.selectedTab = pinned;
    await sleep(100);
    const state = `selected=${gBrowser.selectedTab === pinned} multi=${gBrowser.multiSelectedTabsCount}`;
    const before = reached(pinned);
    BrowserCommands.closeTabOrWindow(null);
    await sleep(100);
    ok(
      "File > Close Tab keeps pinned tab",
      alive(pinned) && reached(pinned) > before,
      `removeTab calls ${reached(pinned) - before} ${state}`
    );

    // Middle click on the tab.
    const beforeMiddle = reached(pinned);
    mouseAt(pinned, "mousedown", 1);
    mouseAt(pinned, "mouseup", 1);
    await sleep(300);
    ok(
      "middle click keeps pinned tab",
      alive(pinned) && reached(pinned) > beforeMiddle,
      `removeTab calls ${reached(pinned) - beforeMiddle}`
    );

    // Context menu "Close Tab", called the way the menu calls it.
    TabContextMenu.contextTab = pinned;
    TabContextMenu.contextTabs = [pinned];
    const beforeMenu = reached(pinned);
    TabContextMenu.closeContextTabs();
    await sleep(100);
    ok(
      "context menu Close Tab keeps pinned tab",
      alive(pinned) && reached(pinned) > beforeMenu
    );

    // Multi-selection of only pinned tabs: removeTabs would otherwise treat
    // "all tabs" as closing the window when nothing else is open.
    gBrowser.selectedTab = pinned;
    gBrowser.addToMultiSelectedTabs(pinned2);
    gBrowser.removeMultiSelectedTabs();
    gBrowser.clearMultiSelectedTabs();
    await sleep(200);
    ok(
      "multi-selected pinned tabs survive",
      alive(pinned) && alive(pinned2) && !window.closed
    );

    // Mixed list (extensions, Firefox View): unpinned closes, pinned stays.
    gBrowser.removeTabs([pinned2, normal]);
    await sleep(300);
    ok(
      "removeTabs closes only the unpinned tab",
      alive(pinned2) && !alive(normal)
    );

    // Real context menu opened on the pinned tab.
    const menu = document.getElementById("tabContextMenu");
    const shown = new Promise(r =>
      menu.addEventListener("popupshown", r, { once: true })
    );
    mouseAt(pinned, "mousedown", 2);
    mouseAt(pinned, "contextmenu", 2);
    const opened = await Promise.race([shown.then(() => true), sleep(3000)]);
    ok("tab context menu opens", opened);
    const closeIds = window.BxTabContextMenu?.hiddenItems || [];
    const visible = () =>
      closeIds.filter(id => !document.getElementById(id)?.hidden);
    const undoClose = document.getElementById("context_undoCloseTab");
    ok(
      "pinned tab menu: close entries hidden",
      opened && closeIds.length == 3 && visible().length == 0,
      `visible=${visible().join(",")}`
    );
    ok("Reopen Closed Tab still shown", opened && !undoClose.hidden);
    ok(
      "Firefox arranged the menu (no layout error)",
      TabContextMenu._tabContextMenuArranged &&
        !consoleErrors.some(e => /MenuSectionLayout/.test(e)),
      consoleErrors.join(" | ")
    );
    if (opened) {
      menu.hidePopup();
      await sleep(300);
    }

    // Unpinned tab and a multi-selection: close entries hidden too (Firefox
    // re-shows them on every opening).
    const normal2 = newTab(false);
    const normal3 = newTab(false);
    await sleep(500);
    for (const [label, setup, target] of [
      ["unpinned tab", () => {}, normal2],
      [
        "multi-selected tabs",
        () => {
          gBrowser.selectedTab = normal2;
          gBrowser.addToMultiSelectedTabs(normal3);
        },
        normal2,
      ],
    ]) {
      setup();
      await sleep(200);
      const shownAgain = new Promise(r =>
        menu.addEventListener("popupshown", r, { once: true })
      );
      mouseAt(target, "mousedown", 2);
      mouseAt(target, "contextmenu", 2);
      if (await Promise.race([shownAgain.then(() => true), sleep(3000)])) {
        ok(
          `${label} menu: close entries hidden`,
          visible().length == 0,
          `visible=${visible().join(",")}`
        );
        menu.hidePopup();
        await sleep(300);
      } else {
        ok(`${label}: context menu opens`, false);
      }
    }
    gBrowser.clearMultiSelectedTabs();

    // Unpinned tabs still close with the keyboard command.
    gBrowser.selectedTab = normal3;
    await sleep(100);
    BrowserCommands.closeTabOrWindow({ ctrlKey: true });
    await sleep(300);
    ok("Ctrl+W closes an unpinned tab", !alive(normal3));

    // Unpin, then close normally.
    gBrowser.unpinTab(pinned2);
    gBrowser.removeTab(pinned2);
    await sleep(300);
    ok("unpinned tab closes normally", !alive(pinned2));

    // Moving a pinned tab to a new window must still work.
    const moving = newTab(true);
    const movedUrl = "about:robots";
    BrowserTestUtilsLoad(moving, movedUrl);
    await sleep(500);
    const win2 = await newWindowFor(() => gBrowser.replaceTabWithWindow(moving));
    await sleep(500);
    ok(
      "pinned tab moves to a new window",
      !alive(moving) &&
        win2.gBrowser.tabs.length == 1 &&
        win2.gBrowser.selectedBrowser.currentURI.spec == movedUrl,
      `tabs=${win2.gBrowser.tabs.length} url=${win2.gBrowser.selectedBrowser.currentURI.spec}`
    );

    // Closing a window that holds pinned tabs closes it without prompts.
    win2.gBrowser.pinTab(win2.gBrowser.tabs[0]);
    const extra = win2.gBrowser.addTrustedTab("about:blank");
    win2.gBrowser.pinTab(extra);
    await sleep(200);
    win2.BrowserCommands.tryToCloseWindow(null);
    await sleep(800);
    ok("window with pinned tabs closes", win2.closed);
  }

  function BrowserTestUtilsLoad(tab, url) {
    tab.linkedBrowser.fixupAndLoadURIString(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  }

  async function finish(error) {
    if (error) {
      ok("test run finished without exception", false, error + "\n" + error.stack);
    }
    Services.console.unregisterListener(consoleListener);
    const summary = {
      firefox: Services.appinfo.version,
      passed: results.filter(r => r.pass).length,
      failed: results.filter(r => !r.pass).length,
      results,
    };
    try {
      await IOUtils.writeUTF8(out, JSON.stringify(summary, null, 2));
    } catch (e) {
      dump("[bloodaxis selftest] cannot write result: " + e + "\n");
    }
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  }

  const watchdog = setTimeout(() => finish(new Error("timeout")), 90000);
  setTimeout(() => {
    run().then(
      () => {
        clearTimeout(watchdog);
        finish();
      },
      e => {
        clearTimeout(watchdog);
        finish(e);
      }
    );
  }, 1500);
})();
