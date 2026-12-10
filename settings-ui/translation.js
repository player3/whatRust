/* Credentials are write-only: blank keeps the saved key; Clear credentials removes it. */
(function () {
  "use strict";
  const invoke = window.__TAURI__.core.invoke;
  const t = (key) => window.I18n ? window.I18n.t(key) : key;
  const el = (id) => document.getElementById("translation_" + id);
  const note = (key) => { el("status").textContent = t(key); };
  let clear = false;
  for (const key of ["enabled", "engine", "incoming_target", "outgoing_target", "deepl_key", "access_key", "secret_key"]) {
    el(key).addEventListener("input", () => { window.__WR_TRANSLATION_DIRTY = true; });
  }
  function show(status) {
    const p = status.preferences;
    el("enabled").checked = p.enabled;
    for (const key of ["engine", "incoming_target", "outgoing_target"]) el(key).value = p[key];
    for (const key of ["deepl_key", "access_key", "secret_key"]) el(key).value = "";
    clear = false;
    window.__WR_TRANSLATION_DIRTY = false;
    note(p.engine === "volcengine" ? (status.volcengine_configured ? "Credenciais configuradas." : "Configure as credenciais.") : (status.deepl_configured ? "Credenciais configuradas." : "Configure as credenciais."));
    engineRows();
  }
  function engineRows() {
    const volc = el("engine").value === "volcengine";
    el("deepl_fields").hidden = volc; el("volc_fields").hidden = !volc;
  }
  el("engine").addEventListener("change", engineRows);
  el("clear").addEventListener("click", () => {
    window.__WR_TRANSLATION_DIRTY = true;
    clear = true; for (const key of ["deepl_key", "access_key", "secret_key"]) el(key).value = "";
    note("As credenciais serão removidas ao salvar a tradução.");
  });
  el("save").addEventListener("click", async () => {
    el("save").disabled = true;
    const update = { preferences: { enabled: el("enabled").checked, engine: el("engine").value, incoming_target: el("incoming_target").value.trim(), outgoing_target: el("outgoing_target").value.trim() } };
    for (const key of ["deepl_key", "access_key", "secret_key"]) {
      const value = el(key).value.trim(); update[key] = value || (clear ? "" : null);
    }
    try { show(await invoke("set_translation_settings", { update })); note("Tradução salva. Os controles aparecem na conversa em até cinco segundos."); }
    catch (e) { el("status").textContent = String(e); }
    finally { el("save").disabled = false; }
  });
  el("save").disabled = true;
  invoke("get_translation_settings").then((status) => { show(status); el("save").disabled = false; }).catch((e) => { el("status").textContent = String(e); });
})();
