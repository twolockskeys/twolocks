export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export async function api(p, opts) {
  const r = await fetch(p, opts), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
export function hashLists(h) {
  return `<h3>Rests on hash functions only</h3><ul>${h.rests.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><h3>Does not</h3><ul>${h.doesNot.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (b) navigator.clipboard?.writeText(b.dataset.copy).then(() => (b.textContent = "Copied"));
});
/** A table that stacks into labelled blocks on narrow screens. cells are HTML strings. */
export function table(heads, rows, cls = []) {
  return `<table class="stack"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td data-h="${esc(heads[i])}"${cls[i] ? ` class="${cls[i](c)}"` : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
