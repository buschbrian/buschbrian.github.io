// Field atlas enhancements. Without this script, every stop, image and
// readout is visible, and the locator and list links jump to each stop.

const stops = [...document.querySelectorAll(".fa-stop")];
const stopIds = new Set(stops.map(stop => stop.id));
const filters = { place: "all", method: "all" };

function pressGroup(buttons, active) {
  for (const button of buttons) button.setAttribute("aria-pressed", String(button === active));
}

function selectStop(id) {
  for (const stop of stops) stop.classList.toggle("is-selected", stop.id === id);
  for (const link of document.querySelectorAll("[data-stop-link]")) {
    if (link.dataset.stopLink === id) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
  for (const marker of document.querySelectorAll("[data-stop-marker]")) {
    marker.classList.toggle("is-selected", marker.dataset.stopMarker === id);
  }
}

function applyFilters() {
  let shown = 0;
  for (const stop of stops) {
    const match = (filters.place === "all" || stop.dataset.place === filters.place) &&
      (filters.method === "all" || stop.dataset.method === filters.method);
    stop.toggleAttribute("data-filter-hidden", !match);
    if (match) shown += 1;
    const marker = document.querySelector(`[data-stop-marker="${stop.id}"]`);
    if (marker) marker.setAttribute("opacity", match ? "1" : "0.35");
  }
  for (const group of ["place", "method"]) {
    const buttons = [...document.querySelectorAll(`[data-filter="${group}"]`)];
    pressGroup(buttons, buttons.find(b => b.dataset.value === filters[group]));
  }
  const status = document.querySelector("[data-browse-status]");
  if (status) {
    status.textContent = shown === stops.length
      ? `Showing all ${stops.length} stops.`
      : shown === 0
        ? "No stop matches both choices. Select All places or All methods."
        : `Showing ${shown} of ${stops.length} stops.`;
  }
}

// Makes a stop visible before the browser scrolls to it. A filter that hides
// the stop is reset to show all stops.
function reveal(id) {
  if (!stopIds.has(id)) return false;
  const stop = document.getElementById(id);
  if (stop.hasAttribute("data-filter-hidden")) {
    filters.place = "all";
    filters.method = "all";
    applyFilters();
  }
  selectStop(id);
  return true;
}

function stopFromHash() {
  return decodeURIComponent(window.location.hash.slice(1));
}

// History steps and direct links: reveal, then scroll after the layout settles.
function followHash() {
  let id = "";
  try {
    id = stopFromHash();
  } catch {
    return;
  }
  if (!reveal(id)) {
    selectStop(null);
    return;
  }
  document.getElementById(id).scrollIntoView({ block: "start" });
}

// Links to a stop, in the list, the locator and each stop. The stop is
// revealed in the click, so the browser's own jump lands on it. A link to the
// stop that is already in the address bar does not change the hash, so the
// script scrolls to it. Clicks with a modifier key keep their browser action.
document.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null;
  if (!link) return;
  const id = link.getAttribute("href").slice(1);
  if (!reveal(id)) return;
  if (window.location.hash === `#${id}`) {
    event.preventDefault();
    document.getElementById(id).scrollIntoView({ block: "start" });
  }
});

// One switch for a group of buttons and the panels they show.
function wireSwitch(groupSelector, buttonAttr, panelAttr, onShow) {
  const group = document.querySelector(groupSelector);
  if (!group) return;
  const buttons = [...group.querySelectorAll(`[${buttonAttr}]`)];
  const root = group.closest(".fa-stop");
  const panels = [...root.querySelectorAll(`[${panelAttr}]`)];
  const key = name => name.replace(/^data-/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const show = value => {
    pressGroup(buttons, buttons.find(b => b.dataset[key(buttonAttr)] === value));
    for (const panel of panels) panel.hidden = panel.dataset[key(panelAttr)] !== value;
    if (onShow) onShow(value);
  };
  group.hidden = false;
  for (const button of buttons) {
    button.addEventListener("click", () => show(button.dataset[key(buttonAttr)]));
  }
  show(buttons[0].dataset[key(buttonAttr)]);
}

const browse = document.querySelector("[data-browse]");
if (browse) {
  browse.hidden = false;
  for (const button of browse.querySelectorAll("[data-filter]")) {
    button.addEventListener("click", () => {
      filters[button.dataset.filter] = button.dataset.value;
      applyFilters();
    });
  }
  applyFilters();
}

// The sun marker moves to the selected model milestone. The two fixed rings
// stay as the labeled positions.
const sun = document.querySelector("[data-sun]");
const moveSun = value => {
  const point = document.querySelector(`[data-sun-point="${value}"]`);
  if (!sun || !point) return;
  sun.style.transform = `translate(${point.dataset.x}px, ${point.dataset.y}px)`;
  for (const label of document.querySelectorAll("[data-sun-label]")) {
    label.setAttribute("font-weight", label.dataset.sunLabel === value ? "700" : "400");
  }
};

wireSwitch("[data-tabs]", "data-view", "data-view-figure");
wireSwitch("[data-milestones]", "data-milestone", "data-milestone-text", moveSun);
wireSwitch("[data-walk]", "data-walk-step", "data-walk-text");

if (stopIds.has(window.location.hash.slice(1))) followHash();
window.addEventListener("hashchange", followHash);
