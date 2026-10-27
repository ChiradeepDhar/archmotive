// Applies the saved or system theme before first paint (kept out of index.html so the CSP needs no inline script).
try {
  var t = localStorage.getItem("am.theme");
  var dark = t ? t === "dark" : !window.matchMedia || window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
} catch (e) {
  document.documentElement.dataset.theme = "dark";
}
