/* On-page edit mode.  Stays dormant until Shift is held 2 seconds on the tailnet. */
(() => {
  const ENDPOINT = /*EDIT_ENDPOINT*/;
  const DRAFT_KEY = "pvp-edit-drafts";
  const HOLD_MS = 2000;
  const PING_TIMEOUT_MS = 2500;

  let timer = null;
  let probing = false;
  let active = false;
  let publishing = false;
  let statusBanner = null;
  let bannerTimer = null;
  let staleCount = 0;

  const starts = new Map();
  const detailsState = new Map();
  let drafts = {};

  let styleEl = null;
  let barEl = null;
  let statusEl = null;
  let confirmEl = null;
  let confirmMsgEl = null;
  let confirmOkEl = null;
  let confirmCancelEl = null;
  let publishBtn = null;
  let discardBtn = null;
  let doneBtn = null;
  let observer = null;
  let pendingConfirm = null;

  const cleanNbsp = (s) => String(s).replace(/(&nbsp;|\u00a0)/gi, " ");

  function cancelTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function loadDrafts() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveDrafts() {
    try {
      if (Object.keys(drafts).length === 0) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
    } catch (_) {}
  }

  function findBlock(key) {
    for (const el of document.querySelectorAll("[data-ck]")) {
      if (el.getAttribute("data-ck") === key) return el;
    }
    return null;
  }

  function changedEdits() {
    const edits = [];
    for (const el of document.querySelectorAll("[data-ck]")) {
      const key = el.getAttribute("data-ck");
      if (!key || !starts.has(key)) continue;
      const before = starts.get(key);
      const html = el.innerHTML;
      if (cleanNbsp(html) !== cleanNbsp(before)) {
        edits.push({ key, before: cleanNbsp(before), html: cleanNbsp(html), el });
      }
    }
    return edits;
  }

  function setStatusBanner(msg, isError = false, timeoutMs = 0) {
    if (bannerTimer !== null) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }
    statusBanner = msg ? { msg, isError } : null;
    updateToolbar();
    if (msg && timeoutMs > 0) {
      bannerTimer = setTimeout(() => {
        statusBanner = null;
        bannerTimer = null;
        updateToolbar();
      }, timeoutMs);
    }
  }

  function updateToolbar() {
    if (!barEl) return;
    const count = changedEdits().length;
    if (statusBanner) {
      statusEl.textContent = statusBanner.msg;
      statusEl.classList.toggle("is-error", statusBanner.isError);
    } else {
      statusEl.classList.remove("is-error");
      let text = count === 0 ? "Editing" : count === 1 ? "1 unpublished change" : `${count} unpublished changes`;
      if (staleCount > 0) {
        text += staleCount === 1 ? " · 1 older draft skipped" : ` · ${staleCount} older drafts skipped`;
      }
      statusEl.textContent = text;
    }
    publishBtn.disabled = publishing || count === 0;
    publishBtn.textContent = publishing ? "Publishing…" : "Publish";
    discardBtn.disabled = publishing || count === 0;
    doneBtn.disabled = publishing;
  }

  function syncBlockState(el) {
    const key = el.getAttribute("data-ck");
    if (!key || !starts.has(key)) return;
    const changed = cleanNbsp(el.innerHTML) !== cleanNbsp(starts.get(key));
    if (changed) el.setAttribute("data-edit-changed", "1");
    else el.removeAttribute("data-edit-changed");
    el.removeAttribute("data-edit-conflict");

    if (changed) {
      drafts[key] = { before: starts.get(key), html: el.innerHTML };
    } else {
      delete drafts[key];
    }
    saveDrafts();
    updateToolbar();
  }

  function prepareElement(el) {
    const key = el.getAttribute("data-ck");
    if (!key) return;
    if (!starts.has(key)) {
      starts.set(key, el.innerHTML);
    }
    el.setAttribute("contenteditable", "true");
    el.setAttribute("spellcheck", "true");

    const draft = drafts[key];
    if (draft && typeof draft.before === "string" && typeof draft.html === "string") {
      if (cleanNbsp(draft.before) === cleanNbsp(starts.get(key))) {
        if (cleanNbsp(el.innerHTML) !== cleanNbsp(draft.html)) {
          el.innerHTML = draft.html;
        }
        if (cleanNbsp(el.innerHTML) !== cleanNbsp(starts.get(key))) {
          el.setAttribute("data-edit-changed", "1");
        } else {
          el.removeAttribute("data-edit-changed");
        }
      } else if (!el.hasAttribute("data-edit-stale-counted")) {
        el.setAttribute("data-edit-stale-counted", "1");
        staleCount += 1;
      }
    }
  }

  function showConfirm(message, confirmLabel, onConfirm) {
    pendingConfirm = onConfirm;
    confirmMsgEl.textContent = message;
    confirmOkEl.textContent = confirmLabel;
    confirmEl.hidden = false;
  }

  function hideConfirm() {
    pendingConfirm = null;
    if (confirmEl) confirmEl.hidden = true;
  }

  function discardAll() {
    for (const el of document.querySelectorAll("[data-ck]")) {
      const key = el.getAttribute("data-ck");
      if (!key || !starts.has(key)) continue;
      if (el.innerHTML !== starts.get(key)) {
        el.innerHTML = starts.get(key);
      }
      el.removeAttribute("data-edit-changed");
      el.removeAttribute("data-edit-conflict");
      delete drafts[key];
    }
    saveDrafts();
    hideConfirm();
    setStatusBanner(null);
  }

  async function publishEdits() {
    if (publishing) return;
    const edits = changedEdits();
    if (edits.length === 0) return;

    hideConfirm();
    publishing = true;
    setStatusBanner(null);

    try {
      const res = await fetch(ENDPOINT + "/save", {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          edits: edits.map(({ key, before, html }) => ({ key, before, html })),
        }),
      });
      let data = null;
      try {
        data = await res.json();
      } catch (_) {}

      if (!res.ok || !data || !data.ok) {
        const errMsg = data && data.error ? data.error : "Couldn't reach the edit server.";
        setStatusBanner(errMsg, true);
        return;
      }

      const conflicts = Array.isArray(data.conflicts) ? data.conflicts : [];
      const conflictKeys = new Set(conflicts.map((c) => c.key));

      for (const item of edits) {
        if (conflictKeys.has(item.key)) {
          item.el.setAttribute("data-edit-conflict", "1");
        } else {
          starts.set(item.key, item.el.innerHTML);
          item.el.removeAttribute("data-edit-changed");
          item.el.removeAttribute("data-edit-conflict");
          delete drafts[item.key];
        }
      }
      saveDrafts();

      if (conflicts.length > 0) {
        setStatusBanner("This text changed since the page loaded.  Reload to see the current version.", true);
      } else {
        const label = data.commit ? `Published (${data.commit})` : "Published";
        setStatusBanner(label, false, 4000);
      }
    } catch (_) {
      setStatusBanner("Couldn't reach the edit server.", true);
    } finally {
      publishing = false;
      updateToolbar();
    }
  }

  function requestDiscard() {
    const count = changedEdits().length;
    if (count === 0) return;
    const noun = count === 1 ? "1 unpublished change" : `${count} unpublished changes`;
    showConfirm(`Discard ${noun}?`, "Discard", discardAll);
  }

  function requestDone() {
    if (publishing) return;
    const count = changedEdits().length;
    if (count === 0) {
      exitEditMode();
      return;
    }
    const noun = count === 1 ? "1 unpublished change" : `${count} unpublished changes`;
    showConfirm(`Leave edit mode?  Your ${noun} stay saved as drafts.`, "Leave edit mode", exitEditMode);
  }

  function onEditInput(e) {
    const el = e.target.closest("[data-ck]");
    if (el) syncBlockState(el);
  }

  function onEditKeydown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirmEl && !confirmEl.hidden) hideConfirm();
      else requestDone();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      publishEdits();
      return;
    }

    const block = e.target && e.target.closest ? e.target.closest("[data-ck][contenteditable='true']") : null;
    if (!block) return;

    if (e.key === "Enter") {
      e.preventDefault();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      document.execCommand("italic", false, null);
      syncBlockState(block);
    }
  }

  function onEditKeyup(e) {
    if (e.key === " ") {
      const block = e.target && e.target.closest ? e.target.closest("[data-ck][contenteditable='true']") : null;
      if (block && block.closest("summary")) e.preventDefault();
    }
  }

  function onEditPaste(e) {
    const block = e.target && e.target.closest ? e.target.closest("[data-ck][contenteditable='true']") : null;
    if (!block) return;
    e.preventDefault();
    const raw = (e.clipboardData || window.clipboardData).getData("text/plain") || "";
    const text = raw.replace(/\r?\n+/g, " ");
    if (!document.execCommand("insertText", false, text)) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        range.collapse(false);
      }
    }
    syncBlockState(block);
  }

  function onEditClick(e) {
    const block = e.target && e.target.closest ? e.target.closest("[data-ck][contenteditable='true']") : null;
    if (!block) return;
    if (block.closest("a") || block.closest("summary") || block.closest("label")) {
      e.preventDefault();
      if (document.activeElement !== block) block.focus();
    }
  }

  function injectStyles() {
    styleEl = document.createElement("style");
    styleEl.textContent = `
[data-ck][contenteditable="true"]:hover,
[data-ck][contenteditable="true"]:focus{outline:1px dashed var(--nt-accent);outline-offset:6px}
[data-ck][contenteditable="true"][data-edit-changed="1"]{outline:1px solid var(--nt-accent);outline-offset:6px}
[data-ck][contenteditable="true"][data-edit-conflict="1"]{outline:1px solid var(--nt-danger);outline-offset:6px}
.pvp-edit-bar{position:fixed;right:16px;bottom:16px;z-index:1100;display:grid;gap:10px;padding:12px 14px;background:var(--nt-surface-raised);border:1px solid var(--nt-border-strong);border-radius:var(--nt-radius-lg);color:var(--nt-text-heading);font-family:var(--nt-font-text);font-size:var(--nt-fs-small);max-width:calc(100vw - 24px);box-shadow:0 12px 32px -12px rgba(0,0,0,.35)}
.pvp-edit-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 14px}
.pvp-edit-status{font-weight:600;line-height:1.35}
.pvp-edit-status.is-error{color:var(--nt-danger)}
.pvp-edit-actions{display:flex;flex-wrap:wrap;gap:8px}
.pvp-edit-btn{appearance:none;border:1px solid var(--nt-border-strong);border-radius:var(--nt-radius-md);background:transparent;color:var(--nt-text-heading);padding:6px 12px;font-family:var(--nt-font-text);font-size:var(--nt-fs-small);font-weight:600;line-height:1.2;cursor:pointer}
.pvp-edit-btn:hover:not(:disabled){background:var(--nt-state-hover)}
.pvp-edit-btn:disabled{opacity:.45;cursor:not-allowed}
.pvp-edit-btn.primary{background:var(--nt-accent);border-color:var(--nt-accent);color:var(--nt-on-accent)}
.pvp-edit-btn.primary:hover:not(:disabled){background:var(--nt-accent-strong);border-color:var(--nt-accent-strong)}
.pvp-edit-confirm{display:grid;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--nt-border)}
.pvp-edit-confirm-msg{line-height:1.35}
@media (max-width:560px){
  .pvp-edit-bar{left:12px;right:12px;bottom:12px;max-width:none}
}`;
    document.head.appendChild(styleEl);
  }

  function buildToolbar() {
    barEl = document.createElement("div");
    barEl.className = "pvp-edit-bar";
    barEl.setAttribute("role", "region");
    barEl.setAttribute("aria-label", "Page editor");

    confirmEl = document.createElement("div");
    confirmEl.className = "pvp-edit-confirm";
    confirmEl.hidden = true;
    confirmMsgEl = document.createElement("div");
    confirmMsgEl.className = "pvp-edit-confirm-msg";
    const confirmBtns = document.createElement("div");
    confirmBtns.className = "pvp-edit-actions";
    confirmOkEl = document.createElement("button");
    confirmOkEl.type = "button";
    confirmOkEl.className = "pvp-edit-btn primary";
    confirmCancelEl = document.createElement("button");
    confirmCancelEl.type = "button";
    confirmCancelEl.className = "pvp-edit-btn";
    confirmCancelEl.textContent = "Cancel";
    confirmOkEl.addEventListener("click", () => { if (pendingConfirm) pendingConfirm(); });
    confirmCancelEl.addEventListener("click", hideConfirm);
    confirmBtns.append(confirmOkEl, confirmCancelEl);
    confirmEl.append(confirmMsgEl, confirmBtns);

    const row = document.createElement("div");
    row.className = "pvp-edit-row";
    statusEl = document.createElement("span");
    statusEl.className = "pvp-edit-status";

    const actions = document.createElement("div");
    actions.className = "pvp-edit-actions";
    publishBtn = document.createElement("button");
    publishBtn.type = "button";
    publishBtn.className = "pvp-edit-btn primary";
    publishBtn.textContent = "Publish";
    publishBtn.addEventListener("click", publishEdits);

    discardBtn = document.createElement("button");
    discardBtn.type = "button";
    discardBtn.className = "pvp-edit-btn";
    discardBtn.textContent = "Discard";
    discardBtn.addEventListener("click", requestDiscard);

    doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "pvp-edit-btn";
    doneBtn.textContent = "Done";
    doneBtn.addEventListener("click", requestDone);

    actions.append(publishBtn, discardBtn, doneBtn);
    row.append(statusEl, actions);
    barEl.append(confirmEl, row);
    document.body.appendChild(barEl);
  }

  function enterEditMode() {
    if (active) return;
    active = true;
    staleCount = 0;
    statusBanner = null;
    starts.clear();
    detailsState.clear();
    drafts = loadDrafts();

    for (const d of document.querySelectorAll("details")) {
      detailsState.set(d, d.open);
      d.open = true;
    }

    injectStyles();
    buildToolbar();

    for (const el of document.querySelectorAll("[data-ck]")) {
      prepareElement(el);
    }

    document.addEventListener("input", onEditInput);
    document.addEventListener("keydown", onEditKeydown);
    document.addEventListener("keyup", onEditKeyup);
    document.addEventListener("paste", onEditPaste);
    document.addEventListener("click", onEditClick, true);

    observer = new MutationObserver((mutations) => {
      // Ignore the toolbar's own updates: updateToolbar() rewrites its text,
      // which would otherwise trigger this observer again without end.
      let prepared = false;
      for (const m of mutations) {
        if (barEl && barEl.contains(m.target)) continue;
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.hasAttribute("data-ck")) { prepareElement(node); prepared = true; }
          for (const child of node.querySelectorAll("[data-ck]")) {
            prepareElement(child);
            prepared = true;
          }
        }
      }
      if (prepared) updateToolbar();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    updateToolbar();
  }

  function exitEditMode() {
    if (!active) return;
    active = false;
    hideConfirm();
    if (bannerTimer !== null) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }

    if (observer) {
      observer.disconnect();
      observer = null;
    }
    document.removeEventListener("input", onEditInput);
    document.removeEventListener("keydown", onEditKeydown);
    document.removeEventListener("keyup", onEditKeyup);
    document.removeEventListener("paste", onEditPaste);
    document.removeEventListener("click", onEditClick, true);

    for (const el of document.querySelectorAll("[data-ck]")) {
      el.removeAttribute("contenteditable");
      el.removeAttribute("spellcheck");
      el.removeAttribute("data-edit-changed");
      el.removeAttribute("data-edit-conflict");
      el.removeAttribute("data-edit-stale-counted");
    }

    for (const [d, wasOpen] of detailsState.entries()) {
      d.open = wasOpen;
    }
    detailsState.clear();

    if (barEl) { barEl.remove(); barEl = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
    statusEl = confirmEl = confirmMsgEl = confirmOkEl = confirmCancelEl = publishBtn = discardBtn = doneBtn = null;
  }

  async function probe() {
    timer = null;
    if (active || probing) return;
    probing = true;
    const ctrl = new AbortController();
    const ab = setTimeout(() => ctrl.abort(), PING_TIMEOUT_MS);
    try {
      const res = await fetch(ENDPOINT + "/ping", {
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        signal: ctrl.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.name === "pvp-edit") enterEditMode();
    } catch (_) {
    } finally {
      clearTimeout(ab);
      probing = false;
    }
  }

  document.addEventListener("keydown", (e) => {
    if (active) return;
    if (e.key === "Shift") {
      if (!e.repeat && timer === null && !e.ctrlKey && !e.altKey && !e.metaKey) {
        timer = setTimeout(probe, HOLD_MS);
      }
    } else {
      cancelTimer();
    }
  });
  document.addEventListener("keyup", (e) => {
    if (e.key === "Shift") cancelTimer();
  });
  document.addEventListener("pointerdown", cancelTimer);
  window.addEventListener("blur", cancelTimer);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelTimer();
  });
})();
