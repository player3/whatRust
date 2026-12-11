(function (root) {
  "use strict";
  // Pure helpers are exported only to Node's test runner.
  const normalize = (text) => String(text || "").replace(/\u00a0/g, " ").trim();
  const valid = (text) => normalize(text).length > 0 && Array.from(text).length <= 5000;
  const sameDraft = (before, now) => before.chat === now.chat && before.editor === now.editor && before.text === now.text;
  if (typeof module !== "undefined" && module.exports) { module.exports = { normalize, valid, sameDraft }; return; }
  if (root.location.origin !== "https://web.whatsapp.com" || root.__wrTranslationInstalled) return;
  root.__wrTranslationInstalled = true;
  const invoke = (cmd, args) => root.__TAURI__.core.invoke(cmd, args);
  const L = (en, pt) => root.__WR_LANG === "pt-BR" ? pt : en;
  let prefs = { enabled: false }, timer, panel, draftAction;
  function button(label, action) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.className = "wr-translate-button";
    b.addEventListener("click", (e) => { if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation(); action(b); }); return b;
  }
  function conversation() {
    const panel = document.querySelector('[data-testid="conversation-panel-messages"], #conversation-panel-messages');
    return document.getElementById("main") || panel?.closest('main, [role="main"]') || panel;
  }
  function snapshot() {
    const main = conversation();
    const editor = main?.querySelector('footer [contenteditable="true"][role="textbox"], footer [contenteditable="true"]');
    const id = main?.querySelector("[data-id]")?.getAttribute("data-id") || "";
    const peer = id.split("_")[1] || "";
    return { chat: peer + "|" + (main?.querySelector("header")?.textContent || ""), editor, text: editor?.innerText || "" };
  }
  const buttonStyles = `
    .wr-translate-button {
      box-sizing: border-box; appearance: none; font: 600 12px/1.3 system-ui;
      color: var(--wr-translate-fg); background: var(--wr-translate-button);
      border: 1px solid var(--wr-translate-border); border-radius: 999px;
      padding: 5px 10px; cursor: pointer; white-space: nowrap;
    }
    .wr-translate-button:hover:not(:disabled) { background: var(--wr-translate-hover); }
    .wr-translate-button:focus-visible { outline: 2px solid #00a884; outline-offset: 2px; }
    .wr-translate-button:disabled { opacity: .55; cursor: default; }
    .wr-translate-button[hidden] { display: none; }
  `;
  function styleIn(container, css) {
    const style = document.createElement("style"); style.textContent = css; container.append(style);
  }
  function updateTheme(main) {
    const themed = main.closest('.dark, .light, [data-theme="dark"], [data-theme="light"]');
    const rgb = root.getComputedStyle(main.querySelector("header") || main).color.match(/[\d.]+/g);
    const dark = themed ? themed.matches('.dark, [data-theme="dark"]') :
      rgb && rgb.length >= 3 && 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 140;
    document.documentElement.dataset.wrTranslationTheme = dark ? "dark" : "light";
  }
  function showPreview(before) {
    if (!valid(before.text)) return;
    if (panel) panel.remove();
    const host = document.createElement("div"); host.dataset.wrTranslation = "preview";
    const shadow = host.attachShadow({ mode: "open" });
    styleIn(shadow, buttonStyles + `
      dialog { box-sizing: border-box; width: min(460px, calc(100vw - 32px)); max-height: calc(100dvh - 32px);
        padding: 20px; border: 1px solid var(--wr-translate-border); border-radius: 16px;
        background: var(--wr-translate-surface); color: var(--wr-translate-fg);
        box-shadow: 0 16px 48px #0004; font: 14px/1.5 system-ui; }
      dialog::backdrop { background: #0b141a70; }
      header, footer { display: flex; align-items: center; gap: 8px; }
      header { justify-content: space-between; margin-bottom: 12px; }
      h2 { margin: 0; font-size: 17px; font-weight: 650; }
      summary { cursor: pointer; color: var(--wr-translate-muted); }
      details p { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 8em; overflow: auto; }
      textarea { box-sizing: border-box; display: block; width: 100%; min-height: 104px; margin-top: 12px;
        padding: 10px 12px; border: 1px solid var(--wr-translate-border); border-radius: 10px;
        background: var(--wr-translate-input); color: inherit;
        font: inherit; resize: vertical; }
      textarea:focus-visible { outline: 2px solid #00a884; outline-offset: 1px; }
      [role="status"] { color: var(--wr-translate-muted); min-height: 1.5em; margin: 8px 0 14px; }
      footer { flex-wrap: wrap; justify-content: flex-end; }
      .wr-translate-button { padding: 7px 11px; }
      .wr-translate-primary, .wr-translate-primary:hover:not(:disabled) { background: #007c65; color: #fff; border-color: #007c65; }
    `);
    const dialog = document.createElement("dialog");
    const header = document.createElement("header");
    const title = document.createElement("h2"); title.id = "wr-draft-title";
    title.textContent = L("Draft translation", "Tradução do rascunho") + " · " + prefs.outgoing_target.toUpperCase();
    dialog.setAttribute("aria-labelledby", title.id);
    const close = button("×", () => dialog.close());
    close.setAttribute("aria-label", L("Cancel", "Cancelar")); header.append(title, close);
    const details = document.createElement("details");
    const summary = document.createElement("summary"); summary.textContent = L("Original draft", "Rascunho original");
    const original = document.createElement("p"); original.textContent = before.text; details.append(summary, original);
    const preview = document.createElement("textarea"); preview.setAttribute("aria-label", L("Editable translation", "Tradução editável"));
    const status = document.createElement("p"); status.setAttribute("role", "status"); status.textContent = L("Translating…", "Traduzindo…");
    const copy = button(L("Copy translation", "Copiar tradução"), async () => {
      try { await navigator.clipboard.writeText(preview.value); status.textContent = L("Copied. Paste into the chat when ready.", "Copiado. Cole na conversa quando quiser."); }
      catch (_) { preview.focus(); preview.select(); status.textContent = L("Press Ctrl/Cmd+C to copy.", "Pressione Ctrl/Cmd+C para copiar."); }
    });
    const use = button(L("Use in composer", "Usar na mensagem"), () => {
      if (!sameDraft(before, snapshot())) { status.textContent = L("The chat or draft changed. Translate again.", "A conversa ou o rascunho mudou. Traduza novamente."); return; }
      dialog.close();
      before.editor.focus();
      const range = document.createRange(); range.selectNodeContents(before.editor);
      const selection = root.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      // Let the webview's editing engine deliver the input event to WhatsApp's editor.
      // Never synthesize Enter or click Send. Copy remains available if this editor refuses insertion.
      if (document.execCommand("insertText", false, preview.value) && normalize(before.editor.innerText) === normalize(preview.value)) { host.remove(); }
      else { dialog.showModal(); status.textContent = L("Could not update the editor. Copy the translation instead.", "Não foi possível atualizar a mensagem. Copie a tradução."); }
    });
    use.classList.add("wr-translate-primary");
    function updateActions() { use.disabled = copy.disabled = preview.readOnly || !valid(preview.value); }
    preview.readOnly = true; preview.addEventListener("input", updateActions); updateActions();
    const actions = document.createElement("footer"); actions.append(copy, use);
    dialog.append(header, details, preview, status, actions); shadow.append(dialog);
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      host.remove();
      if (panel === host) panel = null;
    });
    // Do not let WhatsApp's Enter/Escape shortcuts submit a chat while reviewing.
    host.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.append(host); panel = host; dialog.showModal();
    invoke("translate_message", { text: before.text, direction: "outgoing" }).then((text) => {
      if (!host.isConnected) return;
      if (!sameDraft(before, snapshot())) { status.textContent = L("The chat or draft changed. Translate again.", "A conversa ou o rascunho mudou. Traduza novamente."); return; }
      preview.value = text; preview.readOnly = false; updateActions();
      status.textContent = L("Edit the translation, then insert or copy it.", "Edite a tradução e depois insira ou copie o texto.");
    }).catch((e) => { status.textContent = String(e); });
  }
  const quoted = '[data-testid="quoted-message"], [data-testid="quoted-message-text"], [data-testid="quoted-msg"], blockquote';
  const messageContainer = '[data-testid="msg-container"]';
  const messageId = '[data-id^="false_"], [data-id^="true_"]';
  const messageRow = '.message-in, .message-out, ' + messageId + ', ' + messageContainer;
  const textBody = '[data-pre-plain-text], .selectable-text, [data-testid="msg-text"], [data-testid="selectable-text"]';
  const pageStyles = buttonStyles + `
    :root {
      --wr-translate-fg: #15382d; --wr-translate-muted: #4d625b; --wr-translate-border: #b6cbc3;
      --wr-translate-surface: #fff; --wr-translate-input: #f5f8f7;
      --wr-translate-button: #f5f8f7; --wr-translate-hover: #dcefe8; --wr-translate-result: #e6f4ee;
    }
    :root[data-wr-translation-theme="dark"] {
      --wr-translate-fg: #edf5f3; --wr-translate-muted: #b6c4c3; --wr-translate-border: #596a70;
      --wr-translate-surface: #202c33; --wr-translate-input: #152128;
      --wr-translate-button: #25343a; --wr-translate-hover: #34494c; --wr-translate-result: #243a37;
    }
    [data-wr-translation="history"] { display: block; position: relative; max-width: 100%; }
    .wr-translate-history { position: absolute; z-index: 2; top: 0; right: 3px; transform: translateY(-100%);
      opacity: 0; pointer-events: none; transition: opacity 120ms ease; box-shadow: 0 2px 8px #0002; }
    :is(${messageRow}):hover .wr-translate-history,
    .wr-translate-history:focus { opacity: 1; pointer-events: auto; }
    .wr-translate-history[data-side="left"] { right: calc(100% + var(--wr-translate-gap, 8px)); }
    .wr-translate-history[data-side="right"] { left: calc(100% + var(--wr-translate-gap, 8px)); right: auto; }
    .wr-translate-history[data-side="left"]::after, .wr-translate-history[data-side="right"]::after {
      content: ""; position: absolute; top: 0; bottom: 0; width: 9px;
    }
    .wr-translate-history[data-side="left"]::after { left: 100%; }
    .wr-translate-history[data-side="right"]::after { right: 100%; }
    .wr-translate-result:not([hidden]) { margin-top: 4px; padding: 5px 8px; border-inline-start: 2px solid #00a884;
      border-radius: 4px; background: var(--wr-translate-result); color: var(--wr-translate-fg);
      font: 13px/1.45 system-ui; white-space: pre-wrap; overflow-wrap: anywhere; }
    [data-wr-translation="outgoing"]:not([hidden]) { display: flex; justify-content: flex-end; padding: 4px 12px 2px; }
    @media (hover: none) { .wr-translate-history { opacity: 1; pointer-events: auto; } }
    @media (prefers-reduced-motion: reduce) { .wr-translate-history { transition: none; } }
  `;
  function updateDraft() {
    if (!prefs.enabled) return;
    const before = snapshot();
    const footer = before.editor?.closest("footer");
    if (draftAction?.parentElement !== footer) { draftAction?.remove(); draftAction = null; }
    if (!footer) return;
    if (!draftAction) {
      const label = L("Translate draft", "Traduzir rascunho");
      const b = button(label + " · " + prefs.outgoing_target.toUpperCase(), () => showPreview(snapshot()));
      b.setAttribute("aria-label", label + " → " + prefs.outgoing_target);
      b.setAttribute("aria-haspopup", "dialog");
      draftAction = document.createElement("div"); draftAction.dataset.wrTranslation = "outgoing";
      draftAction.append(b); draftAction.hidden = true; footer.prepend(draftAction);
    }
    draftAction.hidden = !valid(before.text);
  }
  function readMessageText(content) {
    const copy = content.cloneNode(true);
    copy.querySelectorAll('[data-wr-translation], [data-testid="msg-meta"], ' + quoted).forEach((node) => node.remove());
    copy.querySelectorAll('br').forEach((node) => node.replaceWith(document.createTextNode('\n')));
    copy.querySelectorAll('img[alt]').forEach((node) => node.replaceWith(document.createTextNode(node.alt)));
    return normalize(copy.textContent);
  }
  function historyMessages(main) {
    const frames = new Map();
    for (const candidate of main.querySelectorAll(messageRow)) {
      if (candidate.closest(quoted)) continue;
      // Current message rows can expose the bubble without direction classes
      // or boolean-prefixed IDs. Use the same bubble when both forms exist.
      const bubble = candidate.closest(messageContainer) ||
        Array.from(candidate.querySelectorAll(messageContainer)).find((node) => !node.closest(quoted));
      // WhatsApp variants put the direction class on a parent or child of
      // the message-id element. Use a single frame to avoid duplicate buttons.
      const frame = bubble || candidate.closest(messageId) ||
        Array.from(candidate.querySelectorAll(messageId)).find((node) => !node.closest(quoted)) || candidate;
      if (frames.has(frame)) continue;
      const candidates = Array.from(frame.querySelectorAll(textBody))
        .filter((node) => !node.closest(quoted) && !node.closest('[data-wr-translation]'));
      // Prefer the complete message body over an individual nested text span.
      const body = frame.matches(textBody) ? frame : candidates.find((node) => node.hasAttribute('data-pre-plain-text'));
      const content = body || candidates.reverse().find((node) => {
        const parentBody = node.parentElement.closest(textBody);
        return !parentBody || !frame.contains(parentBody);
      });
      frames.set(frame, content);
    }
    return frames;
  }
  function scan() {
    if (!prefs.enabled) return;
    const main = conversation(); if (!main) return;
    updateTheme(main);
    for (const [message, content] of historyMessages(main)) {
      const existing = message.querySelector('[data-wr-translation="history"]');
      const text = content ? readMessageText(content) : "";
      if (existing && existing.__sourceText === text && existing.__sourceNode === content) continue;
      if (existing) existing.remove();
      if (!valid(text)) continue;
      const host = document.createElement("div"); host.dataset.wrTranslation = "history"; host.__sourceText = text; host.__sourceNode = content;
      const result = document.createElement("div"); result.className = "wr-translate-result"; result.setAttribute("role", "status"); result.hidden = true;
      const translate = button(L("Translate", "Traduzir") + " → " + prefs.incoming_target, async (b) => {
        if (!content.isConnected || readMessageText(content) !== text) { host.remove(); scan(); return; }
        b.disabled = true; result.hidden = false; result.textContent = L("Translating…", "Traduzindo…");
        try {
          const target = prefs.incoming_target;
          const output = await invoke("translate_message", { text, direction: "incoming" });
          if (host.isConnected && content.isConnected && readMessageText(content) === text && prefs.enabled && target === prefs.incoming_target) result.textContent = output;
        } catch (e) { if (host.isConnected) result.textContent = String(e); }
        finally { b.disabled = false; }
      });
      translate.classList.add("wr-translate-history");
      function placeAction() {
        const box = host.getBoundingClientRect();
        const bubble = message.getBoundingClientRect();
        const width = translate.offsetWidth;
        const leftGap = 8 + Math.min(18, Math.max(0, box.left - bubble.left));
        const rightGap = 8 + Math.min(18, Math.max(0, bubble.right - box.right));
        let left = 0, right = root.innerWidth;
        // Some WhatsApp bubbles clip at the edge of the text wrapper.
        for (let parent = host.parentElement; parent && parent !== main; parent = parent.parentElement) {
          if (root.getComputedStyle(parent).overflowX === "visible") continue;
          const clip = parent.getBoundingClientRect();
          left = Math.max(left, clip.left);
          right = Math.min(right, clip.right);
        }
        const side = box.right + rightGap + width <= right ? "right" :
          box.left - leftGap - width >= left ? "left" : "inside";
        translate.style.setProperty("--wr-translate-gap", (side === "left" ? leftGap : rightGap) + "px");
        if (translate.dataset.side !== side) translate.dataset.side = side;
      }
      // Listen on the control's own host and the containing bubble without
      // keeping listeners on recycled WhatsApp rows after replacing a control.
      translate.addEventListener("focus", placeAction);
      host.__placeAction = placeAction;
      host.append(translate, result);
      // Stay beside the message body, rather than the outer flex row where
      // WhatsApp can clip or position an extra child outside the bubble.
      if (content === message) message.append(host);
      else content.insertAdjacentElement("afterend", host);
    }
    updateDraft();
  }
  async function refresh() {
    try {
      const next = await invoke("translation_state");
      if (JSON.stringify(next) !== JSON.stringify(prefs)) {
        document.querySelectorAll("[data-wr-translation]").forEach((el) => el.remove()); prefs = next;
      }
      scan();
    } catch (_) { prefs = { enabled: false }; document.querySelectorAll("[data-wr-translation]").forEach((el) => el.remove()); }
  }
  function start() {
    styleIn(document.head, pageStyles);
    document.addEventListener("pointerover", (event) => {
      const row = event.target.closest?.(messageRow);
      if (row && !row.contains(event.relatedTarget)) row.querySelector('[data-wr-translation="history"]')?.__placeAction();
    });
    document.addEventListener("input", (event) => {
      if (event.target.closest?.('footer [contenteditable="true"]')) updateDraft();
    });
    new MutationObserver((changes) => {
      if (timer || !prefs.enabled) return;
      const relevant = changes.some(({ target, addedNodes, removedNodes }) => {
        const node = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
        if (node?.closest('[data-wr-translation]')) return false;
        // Ignore insertion of our own controls, but notice when WhatsApp removes one.
        return removedNodes.length || !addedNodes.length ||
          Array.from(addedNodes).some((child) => !child.matches?.('[data-wr-translation]'));
      });
      if (relevant) timer = setTimeout(() => { timer = null; scan(); }, 200);
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["id", "class", "role", "data-theme", "data-id", "data-testid", "data-pre-plain-text"] });
    refresh(); setInterval(refresh, 5000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true }); else start();
})(typeof window === "undefined" ? globalThis : window);
