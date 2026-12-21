const search = document.querySelector(".map-search");
if (search) {
  const query = search.querySelector("input");
  const status = search.querySelector("[role=status]");
  const isProjects = document.body.dataset.searchScope === "projects";

  if (isProjects) {
    const items = [...document.querySelectorAll(".project-feature, .map-card")];
    const groups = [...document.querySelectorAll(".project-group")];
    const nav = document.querySelector(".section-nav");
    const dayNav = document.querySelector(".day-nav");
    const challengeFilm = document.querySelector(".challenge-film");
    const savedOpen = new Map();
    let wasActive = false;

    const filterProjects = () => {
      const raw = query.value.toLowerCase().trim();
      const words = raw ? raw.split(/\s+/) : [];
      const active = words.length > 0;

      if (active && !wasActive) {
        for (const details of document.querySelectorAll("details.fa-collection")) {
          savedOpen.set(details, details.open);
        }
      }

      let count = 0;
      for (const item of items) {
        const text = item.textContent.toLowerCase();
        const match = !active || words.every(word => text.includes(word));
        item.hidden = !match;
        if (match) count++;
      }

      for (const group of groups) {
        const hasMatch = Boolean(group.querySelector(".project-feature:not([hidden]), .map-card:not([hidden])"));
        group.hidden = active && !hasMatch;
        const details = group.querySelector("details.fa-collection");
        if (details) {
          if (active) details.open = hasMatch;
          else if (savedOpen.has(details)) details.open = savedOpen.get(details);
        }
      }

      if (nav) nav.hidden = active;
      if (dayNav) dayNav.hidden = active;
      if (challengeFilm) challengeFilm.hidden = active;
      wasActive = active;

      status.textContent = active
        ? count === 0 ? "No matches. Try another place, topic, or tool." : count === 1 ? "1 match" : count + " matches"
        : "";
    };

    search.hidden = false;
    query.addEventListener("input", filterProjects);
  } else {
    const items = document.querySelectorAll(".threed-hero, .threed-grid article, #film");
    const sections = document.querySelectorAll(".threed-section:not(#film)");
    const nav = document.querySelector(".threed-nav");

    const filterMaps = () => {
      const raw = query.value.toLowerCase().trim();
      const words = raw ? raw.split(/\s+/) : [];
      const active = words.length > 0;
      let count = 0;
      for (const item of items) {
        const text = item.textContent.toLowerCase();
        item.hidden = active && !words.every(word => text.includes(word));
        if (!item.hidden) count++;
      }
      for (const section of sections) {
        section.hidden = !section.querySelector("article:not([hidden])");
      }
      if (nav) nav.hidden = active;
      status.textContent = active
        ? count === 0 ? "No matches. Try another place or topic." : count === 1 ? "1 result" : count + " results"
        : "";
    };

    search.hidden = false;
    query.addEventListener("input", filterMaps);
    filterMaps();
  }
}
