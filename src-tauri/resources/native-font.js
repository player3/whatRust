// Injected into WhatsApp account views on macOS only (see window.rs).
(function () {
  "use strict";
  if (location.origin !== "https://web.whatsapp.com") return;
  const id = "whatrust-native-font";
  const family = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif';
  const defaultWidth = 360;
  const minWidth = 272;
  const widthKey = "whatrust.chatListWidth";
  const wideWindow = matchMedia("(min-width: 760px)");
  let preferredWidth = defaultWidth;
  try { preferredWidth = Number(localStorage.getItem(widthKey)) || defaultWidth; } catch (_) {}
  let layout, frame;

  function twoPaneLayout(pane) {
    for (let sidebar = pane.closest("#side") || pane; sidebar?.parentElement; sidebar = sidebar.parentElement) {
      const parent = sidebar.parentElement;
      if (parent === document.body) break;
      const style = getComputedStyle(parent);
      if (!style.display.includes("flex") || !style.flexDirection.startsWith("row")) continue;
      const bounds = sidebar.getBoundingClientRect();
      if (bounds.width < minWidth || bounds.height < 160) continue;
      // Skip nested toolbar rows and require a full-height adjacent chat pane.
      const peer = Array.from(parent.children).find(candidate => {
        if (candidate === sidebar || candidate.matches("nav, header")) return false;
        if (["absolute", "fixed"].includes(getComputedStyle(candidate).position)) return false;
        const other = candidate.getBoundingClientRect();
        const adjacent = other.left >= bounds.right - 4 || other.right <= bounds.left + 4;
        return adjacent && other.width >= 160 && other.height >= bounds.height * 0.75 &&
          Math.min(other.bottom, bounds.bottom) - Math.max(other.top, bounds.top) >= bounds.height * 0.75;
      });
      if (peer) return { sidebar, peer };
    }
    return null;
  }

  function clearLayout() {
    if (!layout) return;
    const { sidebar, peer, handle } = layout;
    handle.remove();
    delete sidebar.dataset.wrChatSidebar;
    delete peer.dataset.wrChatPane;
    sidebar.style.removeProperty("--wr-chat-width");
    clearDrawer(layout.drawer);
    layout = null;
  }

  function clearDrawer(drawer) {
    if (!drawer) return;
    delete drawer.dataset.wrChatDrawer;
    drawer.style.removeProperty("--wr-chat-width");
  }

  function syncDrawer(sidebar, width) {
    // WhatsApp paints the separator in a parallel drawer layout. The empty
    // left drawer must follow the visible list or its border stays at 40%.
    const drawer = layout.drawer?.isConnected ? layout.drawer :
      Array.from(sidebar.parentElement.querySelectorAll('[data-testid="drawer-left"]')).find(node =>
        !sidebar.contains(node));
    if (layout.drawer !== drawer) clearDrawer(layout.drawer);
    layout.drawer = drawer;
    if (!drawer) return;
    if (!drawer.hasAttribute("data-wr-chat-drawer")) drawer.dataset.wrChatDrawer = "";
    drawer.style.setProperty("--wr-chat-width", width);
  }

  function setWidth(width, save = false) {
    const { sidebar, peer, handle } = layout;
    const available = sidebar.getBoundingClientRect().width + peer.getBoundingClientRect().width;
    const max = Math.max(minWidth, Math.min(520, Math.floor(available - 320)));
    const value = Math.round(Math.min(max, Math.max(minWidth, width)));
    const cssWidth = `${value}px`;
    sidebar.style.setProperty("--wr-chat-width", cssWidth);
    syncDrawer(sidebar, cssWidth);
    handle.setAttribute("aria-valuemax", max);
    handle.setAttribute("aria-valuenow", value);
    if (save) {
      preferredWidth = value;
      try { localStorage.setItem(widthKey, String(value)); } catch (_) {}
    }
  }

  function sizeSidebar() {
    const pane = document.getElementById("pane-side");
    if (!wideWindow.matches || !pane) { clearLayout(); return; }
    if (layout?.pane === pane && layout.handle.isConnected && layout.peer.isConnected &&
        layout.sidebar.parentElement === layout.peer.parentElement) {
      setWidth(preferredWidth);
      return;
    }
    clearLayout();
    const columns = twoPaneLayout(pane);
    if (!columns) return;
    const { sidebar, peer } = columns;
    const handle = document.createElement("div");
    handle.className = "wr-chat-width-handle";
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-controls", pane.id);
    handle.setAttribute("aria-valuemin", minWidth);
    const label = navigator.language.startsWith("zh") ? "调整会话列表宽度" : "Resize chat list";
    handle.setAttribute("aria-label", label);
    handle.title = label;
    const direction = () => getComputedStyle(sidebar).direction === "rtl" ? -1 : 1;
    let drag;
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      drag = { x: event.clientX, width: sidebar.getBoundingClientRect().width, id: event.pointerId };
      handle.setPointerCapture(drag.id);
      handle.dataset.dragging = "";
      event.preventDefault();
    });
    handle.addEventListener("pointermove", event => {
      if (drag?.id === event.pointerId) setWidth(drag.width + direction() * (event.clientX - drag.x));
    });
    handle.addEventListener("lostpointercapture", () => {
      if (layout?.handle === handle && drag) setWidth(Number(handle.getAttribute("aria-valuenow")), true);
      drag = null;
      delete handle.dataset.dragging;
    });
    handle.addEventListener("dblclick", () => setWidth(defaultWidth, true));
    handle.addEventListener("keydown", event => {
      const step = event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0;
      if (!step && event.key !== "Home") return;
      event.preventDefault();
      event.stopPropagation();
      setWidth(step ? sidebar.getBoundingClientRect().width + direction() * step : defaultWidth, true);
    });
    layout = { ...columns, handle, pane };
    sidebar.dataset.wrChatSidebar = getComputedStyle(sidebar).position === "static" ? "static" : "positioned";
    peer.dataset.wrChatPane = "";
    sidebar.append(handle);
    setWidth(preferredWidth);
  }

  function scheduleSize() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = null; sizeSidebar(); });
  }

  function install() {
    if (!document.head || document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    // Override the site's typography tokens rather than every descendant, so
    // code/monospace runs, emoji, icon fonts and semantic emphasis remain intact.
    style.textContent = `
      :root, body, #app {
        --font-family: ${family} !important;
        --font-family-text: ${family} !important;
        --font-family-heading: ${family} !important;
        --font-family-display: ${family} !important;
      }
      html, body, #app, button, input, textarea, select, [contenteditable="true"] {
        font-family: ${family} !important;
      }
      #pane-side :is([role="row"], [role="listitem"]) { font-size: 13px !important; }
      #pane-side :is([role="row"], [role="listitem"]) :is([role="gridcell"], span[dir]) {
        font-size: 13px !important;
      }
      #pane-side [data-testid="cell-frame-title"],
      #pane-side [data-testid="cell-frame-title"] span,
      #pane-side :is([role="row"], [role="listitem"]) span[title][dir="auto"] {
        font-size: 14px !important; font-weight: 600 !important;
      }
      #pane-side [data-testid="cell-frame-secondary"],
      #pane-side [data-testid="cell-frame-secondary"] span,
      #pane-side :is([role="row"], [role="listitem"]) [data-testid="cell-frame-secondary"] span[dir] {
        font-size: 13px !important;
      }
      #pane-side :is([data-testid="cell-frame-primary-detail"], time),
      #pane-side [data-testid="cell-frame-primary-detail"] span,
      #pane-side :is([role="row"], [role="listitem"]) [data-testid="cell-frame-primary-detail"] span[dir] {
        font-size: 12px !important;
      }
      @media (min-width: 760px) {
        :is([data-wr-chat-sidebar], [data-wr-chat-drawer]) { flex: 0 0 var(--wr-chat-width) !important; width: var(--wr-chat-width) !important;
          min-width: 0 !important; max-width: var(--wr-chat-width) !important; box-sizing: border-box; }
        [data-wr-chat-sidebar="static"] { position: relative; }
        [data-wr-chat-pane] { flex: 1 1 0% !important; min-width: 0 !important; }
        .wr-chat-width-handle { position: absolute; z-index: 3; inset-block: 0; inset-inline-end: 0; width: 7px;
          cursor: col-resize; touch-action: none; }
        .wr-chat-width-handle:is(:hover, :focus-visible, [data-dragging]) { border-inline-end: 2px solid #00a884; }
      }
    `;
    document.head.appendChild(style);
    sizeSidebar();
    addEventListener("resize", scheduleSize);
    const drawerMarker = '[data-testid="drawer-left"], [data-testid="drawer-middle"]';
    new MutationObserver(changes => {
      if (!layout?.handle.isConnected || !layout.pane.isConnected || !layout.peer.isConnected ||
          (layout.drawer && !layout.drawer.isConnected) || changes.some(({ addedNodes }) =>
            Array.from(addedNodes).some(node => node.matches?.(drawerMarker) || node.querySelector?.(drawerMarker)))) scheduleSize();
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", install, { once: true });
  } else install();
})();
