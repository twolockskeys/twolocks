import { $, api } from "./common.js";
api("/api/links").then((l) => { for (const k of ["ca", "x", "github", "npm", "chart"]) $("#" + k).value = l[k] ?? ""; });
$("#af").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = { password: $("#pw").value }; for (const k of ["ca", "x", "github", "npm", "chart"]) b[k] = $("#" + k).value;
  try { await api("/api/links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); $("#aout").textContent = "Saved. Every page shows it now."; $("#pw").value = ""; }
  catch (err) { $("#aout").textContent = err.message; }
});
