// The files are too large for the repository, so they load from the site's Cloudflare R2 bucket.
// On a local server, add ?local to the address to load the working copies in local/web/ instead.
export const VERSION = "v2";
const local =
  ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("local");
export const BASE = local
  ? new URL("./local/web/", import.meta.url).href
  : `https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/grand-wash-flood/${VERSION}/`;
export const DATA = BASE + "data/";

export async function get(file) {
  const answer = await fetch(DATA + file);
  if (!answer.ok) throw new Error(file + " did not load");
  return answer;
}
export const buffer = (file) => get(file).then((r) => r.arrayBuffer());
export const unzip = (file) =>
  get(file).then((r) => new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
