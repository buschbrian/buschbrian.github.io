const navToggle = document.querySelector("[data-nav-toggle]");
const navMenu = document.querySelector("[data-nav-menu]");

if (navToggle && navMenu) {
  const setNavOpen = isOpen => {
    document.body.classList.toggle("nav-open", isOpen);
    navToggle.setAttribute("aria-expanded", String(isOpen));
    navToggle.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
  };

  navToggle.addEventListener("click", () => {
    setNavOpen(!document.body.classList.contains("nav-open"));
  });

  navMenu.addEventListener("click", event => {
    if (!event.target.closest("a")) return;
    setNavOpen(false);
  });

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !document.body.classList.contains("nav-open")) return;
    setNavOpen(false);
    navToggle.focus();
  });

  document.addEventListener("click", event => {
    if (!document.body.classList.contains("nav-open")) return;
    if (navMenu.contains(event.target) || navToggle.contains(event.target)) return;
    setNavOpen(false);
  });
}

const workFilters = document.querySelector(".work-filters");
if (workFilters) {
  const links = [...workFilters.querySelectorAll("a")];
  const cards = document.querySelectorAll(".work-card[data-groups]");
  const showWork = () => {
    const selected = links.find(link => link.hash === location.hash) || links[0];
    for (const link of links) {
      if (link === selected) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
    const group = selected.hash.slice(1);
    let count = 0;
    for (const card of cards) {
      card.hidden = !card.dataset.groups.split(" ").includes(group);
      if (!card.hidden) count++;
    }
    document.getElementById("work-count").textContent = `${selected.textContent}, ${count} results`;
    if (location.hash === selected.hash) document.getElementById("work").scrollIntoView();
  };
  workFilters.hidden = false;
  showWork();
  window.addEventListener("hashchange", showWork);
}

// The home page film. The still image stays on phones, with reduced motion and with data saving.
const loop = document.querySelector("video[data-loop]");
if (loop && matchMedia("(min-width: 741px) and (prefers-reduced-motion: no-preference)").matches && !navigator.connection?.saveData) {
  const button = document.querySelector(".home-pause");
  let paused = false;
  loop.addEventListener("playing", () => { loop.hidden = button.hidden = false; }, { once: true });
  button.addEventListener("click", () => {
    paused = !paused;
    button.textContent = paused ? "Play film" : "Pause film";
    if (paused) loop.pause();
    else loop.play();
  });
  window.addEventListener("load", () => {
    loop.src = loop.dataset.loop;
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) loop.pause();
      else if (!paused) loop.play().catch(() => {});
    }).observe(loop.parentElement);
  });
}

// Collections. Long archives (details[data-archive-for]) are open in the HTML,
// so they work without this script. The script closes them, except the one
// that a link points into. A link to an item, or to the heading named in
// data-archive-for, opens its collection before the browser scrolls.
const hashId = hash => {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
};

const groupsFor = target => {
  const groups = [];
  for (let node = target.parentElement; node; node = node.parentElement) {
    if (node.tagName === "DETAILS") groups.push(node);
  }
  for (const archive of document.querySelectorAll("details[data-archive-for]")) {
    if (archive.dataset.archiveFor === target.id) groups.push(archive);
  }
  return groups;
};

const openGroupsFor = id => {
  const target = id ? document.getElementById(id) : null;
  if (!target) return null;
  for (const group of groupsFor(target)) group.open = true;
  return target;
};

if (document.querySelector("details")) {
  const startTarget = openGroupsFor(hashId(window.location.hash));
  const keepOpen = startTarget ? groupsFor(startTarget) : [];
  for (const archive of document.querySelectorAll("details[data-archive-for]")) {
    if (!keepOpen.includes(archive)) archive.open = false;
  }
  if (startTarget) startTarget.scrollIntoView({ block: "start" });

  window.addEventListener("hashchange", () => {
    const target = openGroupsFor(hashId(window.location.hash));
    if (target) target.scrollIntoView({ block: "start" });
  });

  document.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a[href*='#']") : null;
    if (!link || !(link instanceof HTMLAnchorElement)) return;
    if (link.pathname !== window.location.pathname || link.origin !== window.location.origin) return;
    const target = openGroupsFor(hashId(link.hash));
    if (target && link.hash === window.location.hash) {
      event.preventDefault();
      target.scrollIntoView({ block: "start" });
    }
  });
}

if (document.querySelector("[data-image-viewer], .post-hero-image img, .post-gallery img")) {
  import("./image-viewer.mjs").then(({ initImageViewer }) => initImageViewer()).catch(error => {
    console.warn("The image viewer is unavailable.", error);
  });
}
