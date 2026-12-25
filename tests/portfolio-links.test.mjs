import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const explorer = "/projects/30-day-map-challenge-explorer/";
const read = path => readFileSync(new URL(".." + path, import.meta.url), "utf8");
const days = JSON.parse(read(explorer + "assets/days.json"));

function checkLink(from, to) {
  const page = read(from.split("#")[0] + "index.html");
  assert.ok(page.includes(`href="${to}"`), `${from} needs a link to ${to}`);
  const [path, id] = to.split("#");
  if (id) assert.ok(read(path + "index.html").includes(`id="${id}"`), to);
}

test("Every explorer day has a note that opens that day", () => {
  assert.equal(days.length, 30);
  days.forEach(({ day, note, followUp }, index) => {
    assert.equal(day, index + 1);
    assert.match(note, /^\/notes\//);
    checkLink(note, explorer + "?day=" + day);
    if (followUp) checkLink(followUp, explorer + "?day=" + day);
    checkLink("/projects/", note.split("#")[0]);
  });
});

test("Every note leads to another note", () => {
  const index = read("/notes/index.html");
  const notes = [...index.matchAll(/<h3><a href="(\/notes\/[^"]+\/)">/g)].map(match => match[1]);
  assert.ok(notes.length >= 59);
  for (const note of notes) {
    if (note === "/notes/the-lines-moved-too/") continue; // A script builds this page.
    const page = read(note + "index.html");
    const onward = page.match(/<nav class="(?:read-next|challenge-links)"[^>]*>([\s\S]*?)<\/nav>/);
    assert.ok(onward, `${note} needs links to other notes`);
    for (const [, href] of onward[1].matchAll(/href="(\/[^"#]*)/g)) read(href + "index.html");
  }
});

test("The 2026 notes step through the days in order", () => {
  for (const { day, note } of days) {
    if (day > 28) continue; // Days 29 and 30 share one page.
    const page = read(note + "index.html");
    const bar = page.match(/<nav class="series-bar"[\s\S]*?<\/nav>/)[0];
    const end = page.match(/<nav class="series-steps series-end"[\s\S]*?<\/nav>/)[0];
    // Day 10 has a second part, which comes between Day 10 and Day 11.
    const before = `rel="prev" aria-label="Previous: Day ${day - 1}:`;
    const after = `rel="next" aria-label="Next: Day ${day === 10 ? "10: Prompting, part 2" : day + 1 + ":"}`;
    for (const nav of [bar, end]) {
      if (day > 1) assert.ok(nav.includes(before), `${note} needs the day before`);
      assert.ok(nav.includes(after), `${note} needs the day after`);
    }
  }
});

test("Each standalone scene and its note link both ways, including after launch", () => {
  const projects = readdirSync(new URL("../projects/", import.meta.url));
  for (const name of projects.filter(name => name.endsWith("-3d"))) {
    const path = "/projects/" + name + "/";
    const page = read(path + "index.html");
    const day = Number(page.match(/data-day="(\d+)"/)[1]);
    const { note } = days[day - 1];
    checkLink(note, path);
    checkLink(path, note);
    assert.ok(page.split('id="experience"')[1].includes(`href="${note}"`), path);
  }
});

test("Maps and models link back to the articles that describe them", () => {
  for (const [map, note] of [
    ["/projects/zion-subway/", "/notes/subway-gaussian-splat/"],
    ["/projects/grosvenor-arch/", "/atlas/#grosvenor-arch"],
    ["/projects/beneath-japan/", "/notes/beneath-japan-one-prompt/"],
    ["/projects/park-sound/", "/notes/the-mighty-five-by-decibel/"],
    ["/projects/scent-strata/", "/notes/grand-staircase-scent-strata/"],
    ["/projects/four-rivers/", "/notes/four-rivers-in-relative-elevation/"],
    ["/projects/mule-deer-migration/", "/notes/utah-time-and-space/"],
    ["/projects/mule-deer-migration/", "/notes/south-for-the-winter/"],
    ["/projects/wasatch-avalanches/", "/notes/utah-avalanche-paths/"],
    ["/projects/wasatch-avalanches/", "/notes/wasatch-avalanche-paths/"],
    ["/projects/great-salt-lake-sculpture/", "/notes/great-salt-lake-1847-to-2025/"],
    ["/projects/where-utah-gets-dark/", "/notes/where-utah-gets-dark/"],
    ["/projects/two-lakes/", "/notes/two-lakes-two-river-systems/"],
    ["/projects/drought-block/", "/notes/drought-in-western-basins/"],
    ["/projects/wildfire-starts/", "/notes/utah-wildfire-starts-by-cause/"],
    ["/atlas/#white-rim", "/notes/white-rim-sunrise-skyline/"],
    ["/atlas/#canyon-overlook", "/notes/canyon-overlook-trail-viewshed/"],
    ["/projects/western-water-dashboard-atlas/", "/notes/utah-water-dashboard-rebuild/"],
    ...[4, 13, 15, 18].map(day => {
      const { note } = days[day - 1];
      return [note + "map/", note];
    }),
    [days[16].note + "3d/", days[16].note + "#day-17-bonus"],
    [days[23].note + "rail-reach/", days[23].note + "#rail-reach"]
  ]) {
    checkLink(map, note);
    checkLink(note, map);
  }
});

test("Interactive maps and standalone 3D apps appear in the Projects catalog", () => {
  for (const target of [
    "/projects/beneath/",
    "/projects/beneath-japan/",
    "/projects/beneath-eastern-indonesia/",
    "/projects/beneath-solomon-sea/",
    "/projects/beneath-tonga/",
    "/projects/beneath-alaska/",
    "/projects/where-the-plates-went/",
    "/projects/lake-bonneville/",
    "/projects/bonneville-lighthouses/",
    "/projects/park-sound/",
    "/projects/scent-strata/",
    "/projects/grand-wash-flood/",
    "/projects/point-sublime/",
    "/projects/mule-deer-migration/",
    "/projects/four-rivers/",
    "/projects/moab-exposure/",
    "/projects/san-rafael-swell/",
    "/projects/two-lakes/",
    "/projects/wildfire-starts/",
    "/projects/wasatch-avalanches/",
    "/projects/great-salt-lake-sculpture/",
    "/projects/where-utah-gets-dark/",
    "/projects/western-water-dashboard-atlas/",
    "/notes/utah-park-drive-times/map/",
    "/notes/utah-wildfire-starts-by-cause/map/",
    "/notes/western-reservoir-sources/map/",
    "/notes/western-reservoir-absences/map/",
    "/notes/where-utah-raindrops-end-up/rail-reach/"
  ]) {
    checkLink("/projects/", target);
  }
});

test("Project categories lead to each collection and both galleries", () => {
  const page = read("/projects/index.html");
  const nav = page.match(/<nav class="section-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  for (const id of ["applications", "map-scenes-3d", "interactive-maps", "maps-analysis", "map-challenge-2026", "map-challenge-2024"]) {
    assert.ok(nav.includes(`href="#${id}"`), id);
    assert.ok(page.includes(`id="${id}"`), id);
  }
  for (const path of ["/3d/", "/atlas/"]) {
    assert.ok(nav.includes(`href="${path}"`), path);
  }
});

test("The Beneath page and every map of the series lead to each other", () => {
  const series = ["beneath-japan", "beneath-alaska", "beneath-tonga", "beneath-solomon-sea", "beneath-eastern-indonesia", "where-the-plates-went"]
    .map(name => "/projects/" + name + "/");
  checkLink("/3d/", "/projects/beneath/");
  for (const map of series) {
    checkLink("/projects/beneath/", map);
    checkLink(map, "/projects/beneath/");
    checkLink(map + "videos/", "/projects/beneath/");
    for (const other of series) checkLink(map, other);
    assert.ok(read(map + "index.html").includes(`href="${map}" aria-current="page"`), map);
  }
});
