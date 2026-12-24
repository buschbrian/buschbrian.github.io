import { buildVolume, inflate, readEdge, readWeeks } from "./model.js";

const DATA = new URL("./data/", import.meta.url).href;

addEventListener("message", async ({ data: { facts, wide, deep } }) => {
  try {
    const [edgeFile, weekFile] = await Promise.all([inflate(`${DATA}edge.gz`), inflate(`${DATA}weeks.gz`)]);
    postMessage({ step: 0.25 });
    const edge = readEdge(edgeFile), weeks = readWeeks(weekFile, facts, edge);
    postMessage({ step: 0.35 });
    const volume = buildVolume(weeks, edge, wide, deep, (t) => postMessage({ step: 0.35 + t * 0.6 }));
    postMessage({ edge, weeks, volume }, [edge.buffer, ...["first", "row", "start", "stop", "value"].map((k) => weeks[k].buffer), volume.data.buffer, volume.cover.buffer, volume.blocks.buffer]);
  } catch (error) {
    postMessage({ error: error.message });
  }
});
