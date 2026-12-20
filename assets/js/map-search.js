const search = document.querySelector(".map-search");
const query = search.querySelector("input");
const items = document.querySelectorAll(".threed-hero, .threed-grid article, #film");
const sections = document.querySelectorAll(".threed-section:not(#film)");

function filterMaps() {
  const words = query.value.toLowerCase().trim().split(/\s+/);
  let count = 0;
  for (const item of items) {
    const text = item.textContent.toLowerCase();
    item.hidden = !words.every(word => text.includes(word));
    if (!item.hidden) count++;
  }
  for (const section of sections) {
    section.hidden = !section.querySelector("article:not([hidden])");
  }
  const active = Boolean(words[0]);
  document.querySelector(".threed-nav").hidden = active;
  search.querySelector("[role=status]").textContent = active
    ? count === 0 ? "No matches. Try another place or topic." : count === 1 ? "1 result" : count + " results"
    : "";
}

search.hidden = false;
query.addEventListener("input", filterMaps);
filterMaps();
