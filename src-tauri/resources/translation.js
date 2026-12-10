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
  let prefs = { enabled: false }, timer, panel;
  function button(label, action) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.style.cssText = "font:inherit;font-size:12px;border:1px solid #8696a0;border-radius:8px;padding:5px 9px;background:var(--panel-background,#fff);color:var(--primary,#111);cursor:pointer;margin:4px";
    b.addEventListener("click", (e) => { if (!e.isTrusted) return; e.preventDefault(); e.stopPropagation(); action(b); }); return b;
  }
  function snapshot() {
    const main = document.querySelector("#main");
    const editor = main?.querySelector('footer [contenteditable="true"][role="textbox"], footer [contenteditable="true"]');
    const id = main?.querySelector("[data-id]")?.getAttribute("data-id") || "";
    const peer = id.split("_")[1] || "";
    return { chat: peer + "|" + (main?.querySelector("header")?.textContent || ""), editor, text: editor?.innerText || "" };
  }
  function showPreview(before) {
    if (!valid(before.text)) return;
    if (panel) panel.remove();
    const host = document.createElement("div"); host.dataset.wrTranslation = "preview";
    const shadow = host.attachShadow({ mode: "open" });
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "width:min(560px,80vw);border:1px solid #8696a0;border-radius:12px;padding:20px;background:#fff;color:#111;font:14px system-ui";
    const title = document.createElement("h3"); title.textContent = L("Translate draft — review before sending", "Traduzir rascunho — revise antes de enviar");
    const original = document.createElement("p"); original.textContent = before.text; original.style.whiteSpace = "pre-wrap";
    const preview = document.createElement("textarea"); preview.setAttribute("aria-label", L("Editable translation", "Tradução editável")); preview.style.cssText = "box-sizing:border-box;width:100%;min-height:130px;font:inherit;padding:10px";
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
    const close = button(L("Cancel", "Cancelar"), () => { dialog.close(); host.remove(); });
    use.disabled = copy.disabled = true;
    dialog.append(title, original, preview, status, copy, use, close); shadow.append(dialog);
    // Do not let WhatsApp's Enter/Escape shortcuts submit a chat while reviewing.
    host.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.append(host); panel = host; dialog.showModal();
    invoke("translate_message", { text: before.text, direction: "outgoing" }).then((text) => {
      if (!host.isConnected) return;
      if (!sameDraft(before, snapshot())) { status.textContent = L("The chat or draft changed. Translate again.", "A conversa ou o rascunho mudou. Traduza novamente."); return; }
      preview.value = text; use.disabled = copy.disabled = false;
      status.textContent = L("Review the translation. Nothing is sent automatically.", "Revise a tradução. Nada é enviado automaticamente.");
    }).catch((e) => { status.textContent = String(e); });
  }
  function scan() {
    if (!prefs.enabled) return;
    const main = document.querySelector("#main"); if (!main) return;
    for (const message of Array.from(main.querySelectorAll(".message-in")).slice(-150)) {
      const content = Array.from(message.querySelectorAll(".selectable-text.copyable-text, .selectable-text")).at(-1);
      const text = normalize(content?.textContent); if (!valid(text)) continue;
      const existing = message.querySelector('[data-wr-translation="incoming"]');
      if (existing && existing.__sourceText === text) continue;
      if (existing) existing.remove();
      const host = document.createElement("div"); host.dataset.wrTranslation = "incoming"; host.__sourceText = text;
      const result = document.createElement("div"); result.style.cssText = "white-space:pre-wrap;font-size:13px;padding:4px 8px;border-left:2px solid #00a884"; result.setAttribute("role", "status");
      const translate = button(L("Translate", "Traduzir") + " → " + prefs.incoming_target, async (b) => {
        if (normalize(content.textContent) !== text) { host.remove(); scan(); return; }
        b.disabled = true; result.textContent = L("Translating…", "Traduzindo…");
        try {
          const target = prefs.incoming_target;
          const output = await invoke("translate_message", { text, direction: "incoming" });
          if (host.isConnected && normalize(content.textContent) === text && prefs.enabled && target === prefs.incoming_target) result.textContent = output;
        } catch (e) { if (host.isConnected) result.textContent = String(e); }
        finally { b.disabled = false; }
      });
      host.append(translate, result); message.append(host);
    }
    const footer = main.querySelector("footer");
    if (footer && !footer.querySelector('[data-wr-translation="outgoing"]')) {
      const b = button(L("Translate draft", "Traduzir rascunho") + " → " + prefs.outgoing_target, () => showPreview(snapshot()));
      b.dataset.wrTranslation = "outgoing"; footer.append(b);
    }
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
    new MutationObserver(() => { if (!timer && prefs.enabled) timer = setTimeout(() => { timer = null; scan(); }, 200); }).observe(document.body, { childList: true, subtree: true });
    refresh(); setInterval(refresh, 5000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true }); else start();
})(typeof window === "undefined" ? globalThis : window);
