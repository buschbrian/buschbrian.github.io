const search = document.querySelector(".map-search");
if (search) {
  const query = search.querySelector("input");
  const status = search.querySelector("[role=status]");
  const isCatalog = Boolean(document.body.dataset.searchScope);

  if (isCatalog) {
    // A group on the Notes page can have no details element.
    const groups = [...document.querySelectorAll(".project-group, .note-group")].map(group => {
      const details = group.querySelector("details.fa-collection");
      const summary = details?.querySelector("summary");
      const category = group.querySelector("h2").textContent;
      const items = [...group.querySelectorAll(".project-feature, .map-card, .note-entry")].map(item => ({
        item,
        text: [category, item.textContent, item.dataset.keywords].join(" ").toLowerCase()
      }));
      return { group, details, summary, label: summary?.textContent, items };
    });
    const browseOnly = document.querySelectorAll(".section-nav, .day-nav, .challenge-film");
    const savedOpen = new Map();
    let wasActive = false;

    const matchLabel = count => count === 1 ? "1 match" : count + " matches";

    const filterCatalog = () => {
      const raw = query.value.toLowerCase().trim();
      const words = raw ? raw.split(/\s+/) : [];
      const active = words.length > 0;

      let count = 0;
      for (const { group, details, summary, label, items } of groups) {
        let matches = 0;
        for (const { item, text } of items) {
          item.hidden = !words.every(word => text.includes(word));
          if (!item.hidden) matches++;
        }
        count += matches;
        group.hidden = active && !matches;
        if (!details) continue;
        if (active && !wasActive) savedOpen.set(details, details.open);
        if (active) details.open = matches > 0;
        else if (wasActive) details.open = savedOpen.get(details);
        summary.textContent = active ? matchLabel(matches) : label;
      }

      for (const section of browseOnly) section.hidden = active;
      wasActive = active;

      status.textContent = active
        ? count === 0 ? "No matches. Try another place, topic, or tool." : matchLabel(count)
        : "";
    };

    search.hidden = false;
    query.addEventListener("input", filterCatalog);
    window.addEventListener("pageshow", filterCatalog);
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
