// Tab context menu edits
//
// Hides the close entries: "Close Tab", "Close Duplicate Tabs" and the
// "Close Multiple Tabs" submenu. "Reopen Closed Tab" stays. Tabs are still
// closed with Ctrl+W, middle click or the tab's close button (pinned tabs:
// unpin first, see 10-pinned-tab-guard.js).
//
// Firefox shows and hides these entries itself every time the menu opens, so
// they are hidden again on each opening. This listener is added after
// Firefox's own one on the same menu, so it runs after it.
(function () {
  "use strict";
  const HIDDEN_ITEMS = [
    "context_closeTab",
    "context_closeDuplicateTabs",
    "context_closeTabOptions",
  ];

  const menu = document.getElementById("tabContextMenu");
  if (!menu || window.BxTabContextMenu) {
    return;
  }

  menu.addEventListener("popupshowing", event => {
    if (event.target !== menu) {
      return;
    }
    for (const id of HIDDEN_ITEMS) {
      const item = document.getElementById(id);
      if (item) {
        item.hidden = true;
      }
    }
  });

  window.BxTabContextMenu = { hiddenItems: HIDDEN_ITEMS };
})();
