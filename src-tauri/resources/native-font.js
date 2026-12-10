// Injected into WhatsApp account views on macOS only (see window.rs).
(function () {
  "use strict";
  if (location.origin !== "https://web.whatsapp.com") return;
  const id = "whatrust-native-font";
  const family = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif';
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
      #pane-side [data-testid="cell-frame-title"],
      #pane-side [data-testid="cell-frame-title"] > span,
      #pane-side [role="row"] span[title][dir="auto"],
      #pane-side [role="listitem"] span[title][dir="auto"] {
        font-weight: 600 !important;
      }
    `;
    document.head.appendChild(style);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", install, { once: true });
  } else install();
})();
