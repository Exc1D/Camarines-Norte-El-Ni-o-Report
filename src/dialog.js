// Modal sheets: focus moves in, stays in, and returns to where it came from.
export function trap(box, e) {
  if (e.key !== "Tab") return;
  const f = [...box.querySelectorAll('button, [href], input, select, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
  else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
}

/** Focus back to where it came from; if that is nowhere, at least out of the sheet that closed. */
export function giveBack(el) {
  if (el?.isConnected && el !== document.body) el.focus();
  else document.activeElement?.blur?.();
}

export function createDialog(el, { onClose = () => {} } = {}) {
  let back = null;
  const d = {
    get open() { return !el.hidden; },
    show(focus) {
      if (el.hidden) back = document.activeElement;
      el.hidden = false;
      focus?.focus();
    },
    // `refocus: false` when the reader is being taken somewhere else
    close({ refocus = true } = {}) {
      if (el.hidden) return;
      el.hidden = true;
      onClose();
      if (refocus) giveBack(back);
      back = null;
    },
  };
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-close]")) d.close(); });
  el.addEventListener("keydown", (e) => {
    trap(el, e);
    if (e.key === "Escape") { e.stopPropagation(); d.close(); }
  });
  return d;
}
