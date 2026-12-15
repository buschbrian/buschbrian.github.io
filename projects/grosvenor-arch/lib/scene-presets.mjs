// Scene defaults for the Grosvenor Arch viewer and story.
// This module is the one source for tuned camera positions, neutral captions,
// camera limits and story stops. It has no DOM, Three.js or Spark imports.

export const STORY_STOPS = ["below", "across", "above"];
export const DEFAULT_STOP = "below";

// The controls, the share-link check and the tests use these values.
export const CAMERA_LIMITS = Object.freeze({
  minDistance: 8,
  maxDistance: 540,
  minPolar: 0,
  maxPolar: Math.PI * 0.7,
  floorY: 3.5,
  minFov: 20,
  maxFov: 75,
});

export const PHOTO_FOV = 50;

// Tuned framings and neutral captions. The captions do not state heights,
// rock formations or accuracy that no independent check supports.
export const PRESET_OVERRIDES = Object.freeze({
  overview: {
    pos: [-96, 68, 114],
    target: [0, 26, 0],
    fov: 40,
    title: "Southwest approach",
    note: "The sandstone fin and both openings from above the trail.",
  },
  face: {
    pos: [-38, 49, 46],
    target: [0, 35, 0],
    fov: 44,
    title: "Across the double arch",
    note: "From this side, the far wall fills the gaps behind the two openings.",
  },
  under: {
    title: "Below the spans",
    note: "A low view up toward both openings.",
  },
  crest: {
    title: "Above the bridge",
    note: "An overhead view along the narrow ridge at the top of the arch.",
  },
  back: {
    title: "East flank",
    note: "Flight 3 circled behind the ridge to add views of the back side.",
  },
  boardwalk: {
    pos: [-48, 16, 86],
    target: [0, 32, 0],
    fov: 44,
    title: "Trail approach",
    note: "A low view along the trail toward the cliff face.",
  },
});

export const PHOTO_OVERRIDES = Object.freeze({
  dng_0124: { title: "Boardwalk panorama", desc: "A wide view across the sagebrush flat toward the sandstone fin." },
  dng_0142: { title: "Double window and juniper", desc: "A low frame through both openings and the juniper." },
  dng_0145: { title: "Below the arch", desc: "A low view below the arch, looking up at both openings." },
  dng_0151: { title: "Full sandstone fin", desc: "A distant view of the sandstone fin from the south." },
  dng_0127: { title: "Portrait ridge approach", desc: "A vertical frame looking northeast across the boardwalk." },
  dng_0133: { title: "Over the double crest", desc: "A high view from the east, looking down onto the narrow bridge." },
  dng_0136: { title: "Under the spans (vertical)", desc: "A low vertical frame looking up through both openings." },
  dng_0139: { title: "Inner vault close-up", desc: "A tight frame below the sandstone pillar and the juniper." },
});

// Each story stop opens at an existing camera from the scene metadata.
export const STOP_VIEWS = Object.freeze({
  below: {
    source: "photo",
    id: "dng_0145",
    label: "Below",
    title: "Below: find the juniper",
    note: "A juniper grows in the small left opening. The larger opening is to its right.",
  },
  across: {
    source: "preset",
    id: "face",
    label: "Across",
    title: "Across: the far wall",
    note: "From this side, the far wall fills the gaps behind the two openings.",
  },
  above: {
    source: "photo",
    id: "dng_0133",
    label: "Above",
    title: "Above: the narrow ridge",
    note: "Follow the narrow ridge of rock that joins the two sides.",
  },
});

// Words and figures that the viewer must not show as facts.
export const UNSUPPORTED_CLAIMS = Object.freeze([
  /1:1/,
  /\bmetric\b/i,
  /henrieville/i,
  /\b150\s*(feet|ft)\b/i,
  /\b181\s*(feet|ft)\b/i,
  /360-degree/i,
  /\bdramatic\b/i,
]);

export function findUnsupportedClaims(text) {
  return UNSUPPORTED_CLAIMS.filter(pattern => pattern.test(String(text)));
}

function copyVec(v) {
  return [Number(v[0]), Number(v[1]), Number(v[2])];
}

// Returns new preset and photo lists with the overrides applied.
// The input metadata is not changed.
export function applySceneOverrides(meta) {
  const presets = (meta.presets || []).map(preset => {
    const extra = PRESET_OVERRIDES[preset.id] || {};
    return {
      ...preset,
      ...extra,
      pos: copyVec(extra.pos || preset.pos),
      target: copyVec(extra.target || preset.target),
    };
  });
  const photos = (meta.photos || []).map(photo => {
    const extra = PHOTO_OVERRIDES[photo.id] || {};
    return { ...photo, ...extra, pos: copyVec(photo.pos), target: copyVec(photo.target), fov: PHOTO_FOV };
  });
  return { presets, photos };
}

// Gives the camera for a story stop, from the presets and photos that
// applySceneOverrides returns.
export function resolveStopView(scene, stop) {
  const key = STORY_STOPS.includes(stop) ? stop : DEFAULT_STOP;
  const spec = STOP_VIEWS[key];
  const list = spec.source === "photo" ? scene.photos : scene.presets;
  const found = list.find(item => item.id === spec.id);
  if (!found) return null;
  return {
    stop: key,
    pos: copyVec(found.pos),
    target: copyVec(found.target),
    fov: spec.source === "photo" ? PHOTO_FOV : found.fov,
    title: spec.title,
    note: spec.note,
  };
}

// Keeps the horizontal angle of view of a landscape frame on a portrait
// screen, so both openings stay in the frame. Returns a vertical field of
// view in degrees.
export function fovForAspect(fovDeg, aspect, referenceAspect = 16 / 10, maxFov = 90) {
  if (!(aspect > 0) || aspect >= referenceAspect) return fovDeg;
  const half = (fovDeg * Math.PI) / 360;
  const horizontalHalf = Math.atan(Math.tan(half) * referenceAspect);
  const verticalHalf = Math.atan(Math.tan(horizontalHalf) / aspect);
  return Math.min(maxFov, (verticalHalf * 360) / Math.PI);
}
