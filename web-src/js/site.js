// Every page: the menu (a panel under the bar on narrow screens), copy buttons,
// and quiet reveals on scroll.
import "./common.js";
const top = document.querySelector(".top"), btn = top?.querySelector(".sheet-btn");
if (btn) {
  const set = (open) => { top.classList.toggle("open", open); btn.setAttribute("aria-expanded", String(open)); btn.textContent = open ? "Close" : "Menu"; };
  btn.addEventListener("click", () => set(!top.classList.contains("open")));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && top.classList.contains("open")) { set(false); btn.focus(); } });
  document.addEventListener("click", (e) => { if (top.classList.contains("open") && !top.contains(e.target)) set(false); });
}
const els = document.querySelectorAll(".rise");
if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) els.forEach((el) => el.classList.add("in"));
else {
  const io = new IntersectionObserver((list) => list.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }), { rootMargin: "0px 0px -8% 0px" });
  els.forEach((el) => io.observe(el));
}
