// The open part of the 3D view, where the center ring and its picking ray go.
// Plain numbers in pixels from the top left of the layer.
//   topBottom: bottom edge of the top bar (title, actions, measurement strip)
//   barTop: top edge of the bottom bar; barHidden when the bar is not shown
//   clean: clean view, where all controls and panels are hidden
//   panels: [{ left, top, visible }] for the drawer and the section panel
// A panel on the right narrows the area. A sheet at the bottom shortens it.
// An invisible panel takes no space. The ring never sits under a panel.
export function openArea({ width, height, topBottom, barTop, barHidden, clean, panels = [] }) {
  const top = clean ? 0 : topBottom;
  let bottom = clean || barHidden ? height : barTop;
  let right = width;
  if (!clean) {
    for (const panel of panels) {
      if (!panel.visible) continue;
      if (panel.left > width * 0.4) right = Math.min(right, panel.left);
      else bottom = Math.min(bottom, panel.top);
    }
  }
  if (bottom < top) bottom = top;
  return { top, bottom, right, x: right / 2, y: (top + bottom) / 2 };
}
