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
