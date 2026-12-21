// Build the 24 x 36 print in Illustrator: one layer for each movable piece. Run after furniture.py.
#target illustrator
(function () {
  $.evalFile(new File("D:/GIS/utah-dark/print/furniture.js"));
  var log = [], W = DATA.size[0], H = DATA.size[1], DEG = String.fromCharCode(176);
  app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
  for (var z = app.documents.length - 1; z >= 0; z--) if (app.documents[z].name === "where-utah-gets-dark-24x36.ai") app.documents[z].close(SaveOptions.DONOTSAVECHANGES);
  var preset = new DocumentPreset();
  preset.width = W; preset.height = H; preset.colorMode = DocumentColorSpace.RGB; preset.units = RulerUnits.Points;
  preset.documentBleedLink = true; preset.documentBleedOffset = [9, 9, 9, 9];
  var doc = app.documents.addDocument("Print", preset);
  var ab = doc.artboards[0].artboardRect, X = ab[0], Y = ab[1];
  function rgb(r, g, b) { var c = new RGBColor(); c.red = r; c.green = g; c.blue = b; return c; }
  function hex(h) { return rgb(parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)); }
  // ExtendScript reads chained conditions from the left, so nested ones need parentheses.
  function layer(name) { var l = doc.layers.add(); l.name = name; return l; }
  var fonts = {};
  for (var i = 0; i < app.textFonts.length; i++) { var f = app.textFonts[i]; if (f.name.indexOf("SourceSans3") === 0) fonts[f.name] = f; }
  function font(w) { var f = fonts["SourceSans3-" + w]; if (!f) { log.push("missing font " + w); f = fonts["SourceSans3-Regular"]; } return f; }
  function text(where, s, x, y, size, weight, color, just, opt) {
    opt = opt || {};
    var t = where.textFrames.add(); t.contents = s;
    var a = t.textRange.characterAttributes; a.size = size; a.textFont = font(weight); a.fillColor = hex(color);
    if (opt.track) a.tracking = opt.track;
    if (opt.lead) { a.autoLeading = false; a.leading = opt.lead; }
    t.textRange.paragraphAttributes.justification = just === "R" ? Justification.RIGHT : (just === "C" ? Justification.CENTER : Justification.LEFT);
    var gb = t.geometricBounds, edge = just === "R" ? gb[2] : (just === "C" ? (gb[0] + gb[2]) / 2 : gb[0]);
    t.translate(X + x - edge, Y - y - t.anchor[1]);
    return t;
  }
  function label(where, s, x, y, size, weight, color, just, opt) {
    var h = text(where, s, x, y, size, weight, "#0a0f22", just, opt);
    h.textRange.characterAttributes.strokeColor = hex("#0a0f22"); h.textRange.characterAttributes.strokeWeight = size * 0.3; h.opacity = 62; h.name = "halo";
    return text(where, s, x, y, size, weight, color, just, opt);
  }
  function path(where, pts, close, fill, stroke, width, opacity) {
    var p = where.pathItems.add(), q = [], i;
    for (i = 0; i < pts.length; i++) q.push([X + pts[i][0], Y - pts[i][1]]);
    if (q.length < 900) p.setEntirePath(q); else for (i = 0; i < q.length; i++) { var pt = p.pathPoints.add(); pt.anchor = q[i]; pt.leftDirection = q[i]; pt.rightDirection = q[i]; }
    p.closed = close; p.filled = !!fill; if (fill) p.fillColor = hex(fill); p.stroked = !!stroke;
    if (stroke) { p.strokeColor = hex(stroke); p.strokeWidth = width; p.strokeJoin = StrokeJoin.ROUNDENDJOIN; }
    if (opacity) p.opacity = opacity; return p;
  }
  function move(pts, x, y) { var q = []; for (var i = 0; i < pts.length; i++) q.push([pts[i][0] + x, pts[i][1] + y]); return q; }
  function disc(where, x, y, r, fill, stroke, width, opacity) {
    var e = where.pathItems.ellipse(Y - y + r, X + x - r, 2 * r, 2 * r); e.filled = !!fill; if (fill) e.fillColor = hex(fill);
    e.stroked = !!stroke; if (stroke) { e.strokeColor = hex(stroke); e.strokeWidth = width; }
    if (opacity) e.opacity = opacity; return e;
  }

  var relief = doc.layers[0]; relief.name = "Relief and glow";
  var img = relief.placedItems.add(); img.file = new File(DATA.base); img.width = W + 18; img.height = H + 18; img.position = [X - 9, Y + 9]; img.embed();

  // The fade is a gradient from clear to dark. The land shows through it.
  var fadeLayer = layer("Title fade (see-through)");
  var top = 1960, fade = fadeLayer.pathItems.rectangle(Y - top, X - 9, W + 18, H + 9 - top);
  var g = doc.gradients.add(); g.type = GradientType.LINEAR; g.name = "Title fade";
  while (g.gradientStops.length < 3) g.gradientStops.add();
  var st = [[0, 0], [38, 62], [100, 90]];
  for (var s = 0; s < 3; s++) { g.gradientStops[s].rampPoint = st[s][0]; g.gradientStops[s].color = hex("#080c1d"); g.gradientStops[s].opacity = st[s][1]; }
  var gc = new GradientColor(); gc.gradient = g; fade.filled = true; fade.stroked = false; fade.fillColor = gc;
  fade.rotate(-90, false, false, true, false, Transformation.CENTER);

  var borders = layer("State lines");
  for (var b = 0; b < DATA.borders.length; b++) { var o = DATA.borders[b], ut = o.state === "UT"; path(borders, o.pts, true, null, ut ? "#e9e6f5" : "#aeb3cc", ut ? 0.9 : 0.4, ut ? 75 : 38); }

  var towns = layer("Town names");
  for (var n = 0; n < DATA.towns.length; n++) {
    var w = DATA.towns[n], j = w.side === "L" ? "R" : (w.side === "B" ? "C" : "L");
    var tg = towns.groupItems.add(); tg.name = w.name;
    label(tg, w.name, w.x + w.dx, w.y + (w.side === "B" ? 14 : 3), 10, "MediumIt", "#f1effa", j, {track: 15});
  }

  var roses = layer("Roses"), names = layer("Place names");
  for (var k = 0; k < DATA.roses.length; k++) {
    var r = DATA.roses[k], grp = roses.groupItems.add(); grp.name = r.name;
    if (Math.abs(r.at[0] - r.x) + Math.abs(r.at[1] - r.y) > 1) { path(grp, [r.at, [r.x, r.y]], false, null, "#ffffff", 0.5, 70); disc(grp, r.at[0], r.at[1], 1.4, "#ffffff"); }
    disc(grp, r.x, r.y, r.r, "#0a0f22", null, 0, 58);
    disc(grp, r.x, r.y, r.r, null, "#ffffff", 0.45, 60);
    for (var p = 0; p < r.petals.length; p++) path(grp, move(r.petals[p], r.x, r.y), true, "#ffe3a6", null, 0, 96);
    disc(grp, r.x, r.y, 1.5, "#ffffff");
    var lg = names.groupItems.add(); lg.name = r.name;
    var gap = r.r + 6, jj = r.side === "L" ? "R" : (r.side === "T" ? "C" : "L"), lx = r.x + (r.side === "L" ? -gap : (r.side === "R" ? gap : 0)), ly = r.side === "T" ? r.y - r.r - 16 : r.y - 1;
    label(lg, r.name, lx, ly, 13.5, "Semibold", "#ffffff", jj);
    label(lg, r.detail, lx, ly + 11.5, 9, "Regular", "#ffe9bf", jj);
  }

  var L = 84, title = layer("Title");
  text(title, "Where Utah Gets Dark", L - 5, 2206, 96, "Semibold", "#ffffff", "L", {track: -12});
  var intro = layer("Introduction");
  text(intro, "Twenty-eight certified dark-sky places, and the towns whose light\rreaches the sky above each one. The land is lit the way the model\rsays town light falls on it on a clear night with no Moon.", L, 2262, 21, "Regular", "#e4e2f2", "L", {lead: 29});

  var ck = layer("Glow key"), kx = L, ky = 2408, kw = 520;
  text(ck, "Town light compared with a natural night sky", kx, ky - 14, 14, "Semibold", "#ffffff", "L");
  var kg = doc.gradients.add(); kg.type = GradientType.LINEAR; kg.name = "Glow scale";
  while (kg.gradientStops.length < DATA.ramp.length) kg.gradientStops.add();
  for (var q = 0; q < DATA.ramp.length; q++) { kg.gradientStops[q].rampPoint = DATA.ramp[q][0]; kg.gradientStops[q].midPoint = 50; kg.gradientStops[q].color = rgb(DATA.ramp[q][1][0], DATA.ramp[q][1][1], DATA.ramp[q][1][2]); }
  var kc = new GradientColor(); kc.gradient = kg; var bar = ck.pathItems.rectangle(Y - ky, X + kx, kw, 16); bar.fillColor = kc; bar.stroked = true; bar.strokeColor = hex("#ffffff"); bar.strokeWidth = 0.4;
  for (var c = 0; c < DATA.ticks.length; c++) { var tx = kx + kw * DATA.ticks[c][0]; path(ck, [[tx, ky + 16], [tx, ky + 22]], false, null, "#ffffff", 0.6); text(ck, DATA.ticks[c][1], tx, ky + 35, 11, "Regular", "#e4e2f2", c === 0 ? "L" : (c === DATA.ticks.length - 1 ? "R" : "C")); }

  var rk = layer("Rose key"), cx = 1070, cy = 2330, KR = DATA.key.r;
  disc(rk, cx, cy, KR, "#0a0f22", null, 0, 58); disc(rk, cx, cy, KR, null, "#ffffff", 0.7, 70);
  for (var u = 0; u < DATA.key.petals.length; u++) path(rk, move(DATA.key.petals[u], cx, cy), true, "#ffe3a6", null, 0, 96);
  disc(rk, cx, cy, 3, "#ffffff");
  text(rk, "N", cx, cy - KR - 8, 12, "Semibold", "#ffffff", "C");
  text(rk, "How to read a rose", cx + KR + 34, cy - 72, 14, "Semibold", "#ffffff", "L");
  text(rk, "This is Bryce Canyon. Each petal covers 10 degrees\rof the horizon and points toward the light. A petal\rwith twice the area holds twice the share of the glow.\rThe ring is a 25% share.", cx + KR + 34, cy - 50, 13, "Regular", "#e4e2f2", "L", {lead: 18});
  var row = 0;
  for (var d = 0; d < DATA.key.detail.length; d++) {
    var e = DATA.key.detail[d]; if (e.bearing === null || row > 3) continue;
    text(rk, Math.round(e.share * 100) + "%", cx + KR + 64, cy + 34 + row * 17, 13, "Semibold", "#ffe3a6", "R");
    text(rk, e.name.split(",")[0] + ", bearing " + Math.round(e.bearing) + DEG, cx + KR + 72, cy + 34 + row * 17, 13, "Regular", "#e4e2f2", "L"); row++;
  }

  var sb = layer("Scale"), sx = W - 84 - 100 * DATA.km, sy = 2500;
  path(sb, [[sx, sy - 5], [sx, sy], [sx + 100 * DATA.km, sy], [sx + 100 * DATA.km, sy - 5]], false, null, "#ffffff", 0.8);
  text(sb, "100 kilometers (62 miles)", sx, sy + 14, 11, "Regular", "#e4e2f2", "L");
  text(sb, "1:850,000", W - 84, sy + 14, 11, "Regular", "#e4e2f2", "R");
  var src = layer("Sources");
  text(src, "Night lights: 12-month median, July 2024 to June 2025, VIIRS Day/Night Band, World Bank Light Every Night. Glow: the published model of Duriscoe and others (2018), checked against National Park Service\rnight sky measurements. Town shares are modeled, not measured. Terrain: AWS Terrain Tiles, 1.9 times vertical relief. Places: Utah Office of Tourism list, December 2026. UTM zone 12 north.", L, 2502, 9.5, "Regular", "#b9b8d0", "L", {lead: 13});

  var po = new PDFSaveOptions(); po.compatibility = PDFCompatibility.ACROBAT7; po.preserveEditability = false; po.generateThumbnails = false;
  po.colorCompression = CompressionQuality.JPEGMAXIMUM; po.colorDownsamplingMethod = DownsampleMethod.NODOWNSAMPLE; po.bleedOffsetRect = [9, 9, 9, 9];
  doc.saveAs(new File(DATA.out + "/where-utah-gets-dark-24x36.pdf"), po);
  var ai = new File(DATA.out + "/where-utah-gets-dark-24x36.ai"), so = new IllustratorSaveOptions(); so.pdfCompatible = true; so.compressed = true; doc.saveAs(ai, so);
  var ex = new ExportOptionsPNG24(); ex.artBoardClipping = true; ex.antiAliasing = true; ex.horizontalScale = ex.verticalScale = 200; doc.exportFile(new File(DATA.out + "/proof.png"), ExportType.PNG24, ex);
  log.push("layers " + doc.layers.length + ", text " + doc.textFrames.length + ", paths " + doc.pathItems.length + ", saved " + doc.saved);
  return log.join("; ");
})();
