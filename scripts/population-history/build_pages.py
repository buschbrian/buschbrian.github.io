"""Write the story page and the paper page of notes/the-lines-moved-too.

Every number from the paper is read from its generated _variables.yml. The paper
body is the Quarto HTML output with the site header, a contents list and image
paths. Its words are not changed.

  python build_pages.py --paper <folder with paper.html, paper.pdf> --source <paper/> --out notes/the-lines-moved-too
"""

import argparse
import html
import json
import re
import shutil
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
SITE = "https://buschbrian.github.io"
SLUG = "notes/the-lines-moved-too"
DATE = "2026-12-16"
TITLE = "The Lines Moved Too"
DESCRIPTION = (
    "Sixty years of growth in Salt Lake County, with 3D and interactive maps. "
    "The census lines changed as the county grew, so each finding is tested two ways."
)
PAPER_TITLE = "Comparing population and housing change across changing census boundaries: Salt Lake County, 1990–2020"
PAPER_DESCRIPTION = (
    "A working paper on how to compare small areas when census lines change, with the full text, "
    "tables, figures, appendices and references."
)
CARD_ALT = (
    "Salt Lake County in 3D, seen from the southwest. Blue-white columns on dark terrain "
    "show the number of people in each 400 m cell in 2020."
)
AI = (
    "AI agents helped write the code, the analysis and the text, under written rules. "
    "Separate AI agents then used their own code to compute the reported numbers again. "
    "I made the decisions and approved each run. No outside reviewer has checked the paper."
)
FIGURE_ALTS = {
    "figure-1": "Map of Salt Lake County population by census tract in 1960, on 1960 tract lines. Many small tracts cover Salt Lake City. A few very large tracts cover the west and south of the county and the mountains.",
    "figure-2": "Map of population change by 2020 census tract from 1990 to 2020. The largest gains, in dark green, are in the south and west of the valley. Small losses, in purple, are scattered through the older north and east.",
    "figure-3": "Map of percent population change by 2020 census tract from 1990 to 2020. The highest percentages are in the southwest. Tracts with fewer than 100 people in 1990 are gray.",
    "figure-4": "Map of median household income by 2020 census tract for 2020 to 2024. Higher incomes are along the east side and in the south of the valley.",
    "F1-population-2010-2020": "Two maps of loss and very slow growth from 2010 to 2020. One uses common zones and the other uses fixed 2020 tracts. Both show loss in parts of the older valley and gain in the south and west.",
    "F5-developed_share_start": "Six scatter charts of annual growth rate against the developed share of land at the start of each decade. There is one row for zones and one for tracts. Growth rates fall as the developed share rises.",
}
CLASS_CSS = """.lm-space { margin-top: 28px; }
      .lm-k1 { background: #803c21; } .lm-k2 { background: #ed7d2b; } .lm-k3 { background: #ffdb80; }
      .lm-k4 { background: #ccdefa; } .lm-k5 { background: #ff8f4d; }
      .lm-c0 { background: #fff6cc; } .lm-c1 { background: #eff3ff; } .lm-c2 { background: #c6dbef; } .lm-c3 { background: #9ecae1; }
      .lm-c4 { background: #6baed6; } .lm-c5 { background: #3182bd; } .lm-c6 { background: #08519c; }
      .lm-z1 { background: #eaeff7; } .lm-z2 { background: #9db4e6; } .lm-z3 { background: #f2a25c; }
      .lm-l1 { background: #6e2f1a; } .lm-l2 { background: #944220; } .lm-l3 { background: #c05c26; }
      .lm-l4 { background: #e47f33; } .lm-l5 { background: #f5ab54; } .lm-l6 { background: #ffd680; }
      .lm-p1 { background: #762a83; } .lm-p2 { background: #c2a5cf; } .lm-p3 { background: #f7f7f7; } .lm-p4 { background: #5aae61; } .lm-p5 { background: #9a9a9a; }
      .lm-tracts { background: #c4561a; } .lm-zonesc { background: #2b4bb8; }
      .lm-d1 { fill: #e3e9f8; stroke: #2b4bb8; stroke-width: 2; } .lm-d2 { stroke: #2b4bb8; stroke-width: 2; stroke-dasharray: 4 5; opacity: .45; }
      .lm-d3 { paint-order: stroke; stroke: #e3e9f8; stroke-width: 8; }"""


def read_variables(path):
    values, group = {}, None
    for line in path.read_text(encoding="utf-8").splitlines():
        if match := re.match(r"^([\w-]+):\s*$", line):
            group = match[1]
        elif group and (match := re.match(r"^\s+([\w.-]+):\s*(.*)$", line)):
            values[f"{group}.{match[1]}"] = match[2].strip("\"'")
    return values


def flatten(prefix, value, out):
    if isinstance(value, dict):
        for key, item in value.items():
            flatten(f"{prefix}.{key}", item, out)
    elif isinstance(value, list):
        for i, item in enumerate(value):
            flatten(f"{prefix}.{i}", item, out)
    else:
        out[prefix] = f"{value:,}" if isinstance(value, int) else str(value)


def number(text):
    return float(text.replace(",", "").replace("−", "-"))


def fill(text, values):
    def swap(match):
        key, _, kind = match[1].partition("|")
        if key not in values:
            raise SystemExit(f"no value for {key}")
        value = values[key]
        return f"{number(value) * 100:.1f}" if kind == "pct" else value

    for _ in range(3):
        text = re.sub(r"\{\{([^{}]+)\}\}", swap, text)
    return text


def page(title, description, url, body, css, kind, image_alt, published, extra=""):
    data = {
        "@context": "https://schema.org",
        "@type": kind,
        "headline": title,
        "description": description,
        "image": f"{SITE}/assets/images/the-lines-moved-too-card.jpg",
        "datePublished": published,
        "dateModified": DATE,
        "mainEntityOfPage": {"@type": "WebPage", "@id": url},
        "author": {"@id": f"{SITE}/#brian"},
        "publisher": {"@id": f"{SITE}/#brian"},
        "isPartOf": {"@type": "CollectionPage", "@id": f"{SITE}/notes/", "name": "Notes"},
    }
    source = (HERE.parents[1] / "notes/forty-years-of-ground/index.html").read_text(encoding="utf-8")
    header = re.search(r"    <header class=\"site-header\">.*?</header>", source, re.S)[0]
    header = header.replace('<a href="/projects/">Projects</a>', '<a href="/projects/">Projects</a><a href="/atlas/">Atlas</a>')
    footer = re.search(r"    <footer class=\"site-footer\">.*?</footer>", source, re.S)[0]
    footer = footer.replace('<a href="/projects/#map-challenge-2026">Back to projects</a>', '<a href="/notes/">Back to notes</a>')
    short = html.escape(title if len(title) < 60 else "Working paper: " + TITLE)
    description = html.escape(description)
    alt = html.escape(image_alt)
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="{description}">
    <meta name="theme-color" content="#ffffff">
    <title>{short} | Brian Busch, GISP</title>
    <link rel="icon" href="/favicon.svg?v=3" type="image/svg+xml">
    <link rel="icon" href="/favicon-32x32.png?v=3" type="image/png" sizes="32x32">
    <link rel="icon" href="/favicon-16x16.png?v=3" type="image/png" sizes="16x16">
    <link rel="icon" href="/favicon.ico?v=3" sizes="32x32">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="Brian Busch">
    <meta property="og:url" content="{url}">
    <meta property="og:title" content="{short} | Brian Busch, GISP">
    <meta property="og:description" content="{description}">
    <meta property="og:image" content="{SITE}/assets/images/the-lines-moved-too-card.jpg">
    <meta property="og:image:alt" content="{alt}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="article:author" content="Brian Busch">
    <meta property="article:published_time" content="{published}T12:00:00-07:00">
    <meta name="twitter:card" content="summary_large_image">
    <link rel="canonical" href="{url}">
    <link rel="preload" href="/assets/fonts/inter-latin-var.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="/assets/css/site.css">
    <link rel="stylesheet" href="/{SLUG}/story.css">
    <style>
      {css}
    </style>
    <script type="application/ld+json">
{json.dumps(data, indent=2, ensure_ascii=False)}
    </script>{extra}
  </head>
  <body{' class="lm-story-page"' if extra else ""}>
    <a class="skip-link" href="#main">Skip to content</a>
{header}

    {body}

{footer}
    <script src="/assets/js/site.js"></script>
  </body>
</html>
"""


def story_blocks(figures, refs):
    years = list(figures["population"])
    top = max(figures["population"].values())
    blocks = {}
    blocks["decade-maps"] = "".join(
        f'<picture><source type="image/webp" srcset="images/tracts-{y}.webp"><img{" class=" + chr(34) + "is-on" + chr(34) if y == "1960" else ""} data-map="{y}" src="images/tracts-{y}.jpg" '
        f'alt="Census tracts of Salt Lake County in {y}: {figures["tracts"][y]} tracts colored by population." width="1423" height="1353" loading="lazy"></picture>'
        for y in years)
    blocks["decade-bars"] = "".join(
        f'<button type="button" data-year="{y}" data-people="{figures["population"][y]:,}" data-tracts="{figures["tracts"][y]}" aria-pressed="{"true" if y == "1960" else "false"}">'
        f'<b>{figures["population"][y] / 1000:,.0f}K</b><i class="lm-b{y}"></i>{y}</button>'
        for y in years)
    blocks["land-rows"] = "".join(f'<tr><th scope="row">{y}</th><td>{d:.1f}</td><td>{i:.1f}</td></tr>' for y, d, i in figures["land"])
    names = {"developed_km2": "Developed land and homes", "impervious_km2": "Hard surface and people"}
    cells = {"baseline": "all cells", "exclude_below_50": "confidence 50 or more", "exclude_below_70": "confidence 70 or more"}
    rows = []
    for pair, pair_name in names.items():
        for cut, cut_name in cells.items():
            for route in ("Fixed 2020 tracts", "Common zones"):
                fixed = route.startswith("Fixed")
                found = sorted((r for r in figures["rho"] if r[4] == pair and r[3] == cut and (r[0] == "2020 tracts") == fixed), key=lambda r: r[1])
                assert len(found) == 3
                rows.append(f'<tr><th scope="row">{pair_name}, {cut_name}</th><td>{route}</td>' + "".join(f"<td>{r[5]:.2f}</td>" for r in found) + "</tr>")
    blocks["rho-rows"] = "".join(rows)
    rows = []
    share = {tuple(r[:5]): r[5] for r in figures["share"]}
    for measure, measure_name in (("housing_units", "Homes"), ("population", "People")):
        for decade, basis, label in (("2000-2010", "start", "2000"), ("2010-2020", "start", "2010"), ("2010-2020", "2000", "2000")):
            for cut, cut_name in (("0.25", "25%"), ("0.5", "50%"), ("0.75", "75%"), ("proportional", "Split by share")):
                tract, zone = (share[(decade, basis, leg, measure, cut)] for leg in ("tract", "zone"))
                rows.append(f'<tr><th scope="row">{measure_name}, {decade.replace("-", " to ")}</th><td>{label}</td><td>{cut_name}</td><td>{tract * 100:.1f}%</td><td>{zone * 100:.1f}%</td></tr>')
    blocks["share-rows"] = "".join(rows)
    findings = json.loads((HERE / "findings.json").read_text(encoding="utf-8"))
    groups = {"holds": ("✓", "Holds"), "limit": ("~", "With a limit"), "depends": ("?", "Depends"), "no": ("✕", "Does not hold"), "open": ("○", "Exploratory")}
    filters = [("all", "All", len(findings))] + [(g, name, sum(f["group"] == g for f in findings)) for g, (_, name) in groups.items()]
    blocks["board-filters"] = "".join(
        f'<label><input type="radio" name="verdict" value="{g}"{" checked" if g == "all" else ""}><span>{name} ({n})</span></label>' for g, name, n in filters)
    blocks["board-cards"] = "".join(
        f'<article class="lm-card" data-verdict="{f["group"]}"><p class="lm-verdict"><i aria-hidden="true">{groups[f["group"]][0]}</i>{f["verdict"]}</p>'
        f'<h3>{f["number"]}. {f["title"]}</h3><p>{f["text"]}</p><p class="lm-rule">Rule: {f["rule"][0].lower() + f["rule"][1:]}</p><a href="paper/#{f["link"]}">See finding {f["number"]} in the paper</a></article>' for f in findings)
    blocks["refs"] = re.sub(r' id="ref-[^"]+"', "", refs)
    size = " ".join(f".lm-b{y} {{ --size: {figures['population'][y] / top:.4f}; }}" for y in years)
    return {f"block.{k}": v for k, v in blocks.items()}, size


def paper_body(source, folder, out):
    text = source[source.index("<body>") + 6 : source.rindex("</body>")]
    abstract = re.search(r'<div class="abstract">.*?<p>(.*?)</p>', text, re.S)[1]
    toc = re.search(r'<nav id="TOC".*?</h2>(.*?)</nav>', text, re.S)[1]
    toc = re.sub(r' id="toc-[^"]*"', "", toc)
    body = text[text.index("</nav>", text.index('id="TOC"')) + 6 :]
    body = re.sub(r"</?section[^>]*>|</?main[^>]*>", "", body)
    images = out / "figures"
    images.mkdir(parents=True, exist_ok=True)

    def picture(match):
        path = (folder / match[1]).resolve()
        name = path.stem
        target = name.lower().replace("_", "-")
        image = Image.open(path).convert("RGB")
        image.thumbnail((2000, 2400))
        image.save(images / f"{target}.webp", quality=86, method=6)
        image.save(images / f"{target}.jpg", quality=86, optimize=True, progressive=True)
        return (f'<a href="figures/{target}.jpg"><picture><source type="image/webp" srcset="figures/{target}.webp">'
                f'<img src="figures/{target}.jpg" alt="{html.escape(FIGURE_ALTS[name])}" width="{image.width}" height="{image.height}" loading="lazy"></picture></a>')

    body = re.sub(r'<p>(<img src="([^"]+)"[^>]*>)</p>', r"\1", body)
    body = re.sub(r'<img src="([^"]+)"[^>]*>', picture, body)
    body = re.sub(r"<colgroup>.*?</colgroup>", "", body, flags=re.S)

    def float_block(match):
        key, inner = match[1], match[2]
        caption = re.search(r"<figcaption[^>]*>(.*?)</figcaption>", inner, re.S)[1].strip()
        inner = re.sub(r"<figcaption[^>]*>.*?</figcaption>", "", inner, flags=re.S)
        label = html.escape(html.unescape(re.sub(r"<[^>]+>", "", caption)), quote=True)
        inner = re.sub(r"<table[^>]*>", f'<section class="lm-scroll" tabindex="0" aria-label="{label}"><table>', inner)
        inner = inner.replace("</table>", "</table></section>")
        inner = re.sub(r'<div aria-describedby="[^"]*">', "<div>", inner)
        return f'<figure id="{key}"><figcaption>{caption}</figcaption>{inner.strip()}</figure>'

    body = re.sub(r'<div id="((?:fig|tbl)-[\w-]+)" class="quarto-float[^"]*">\s*<figure class="[^"]*">(.*?)</figure>\s*</div>', float_block, body, flags=re.S)
    body = re.sub(r' style="[^"]*"', "", body)
    noise = re.compile(r' (?:data-(?!cites)[\w-]+|class="(?:header|odd|even|anchored|unnumbered|quarto-xref|header-section-number|caption-top)")(?:="[^"]*")?')
    body = re.sub(r"<[a-z][^>]*>", lambda tag: noise.sub("", tag[0]), body)
    body = body.replace(' role="list"', "").replace(' role="listitem"', "").replace(' role="doc-biblioref"', "")
    body = body.replace(' xmlns="http://www.w3.org/1998/Math/MathML"', "")
    body = re.sub(r"<th>\s*</th>", "<td></td>", body)
    body = re.sub(r"<th>", '<th scope="col">', body)
    body = re.sub(r"\n{3,}", "\n\n", body)
    body = "\n".join(line.rstrip() for line in body.splitlines())
    refs = re.search(r'<div id="refs"[^>]*>(.*?)</div>\s*</div>', body, re.S)[1] + "</div>"
    note = re.search(r'<div id="refs".*?</div>\s*</div>\s*(<p><em>Note\.</em> †.*?</p>)', body, re.S)
    words = lambda markup: html.unescape(re.sub(r"<[^>]+>", " ", markup)).split()
    if words(body) != words(text[text.index("</nav>", text.index('id="TOC"')) + 6 :]):
        raise SystemExit("the words of the paper changed")
    counts = {
        "tables": len(re.findall(r'<figure id="tbl-', body)),
        "figures": len(re.findall(r'<figure id="fig-', body)),
        "refs": len(re.findall(r'id="ref-', refs)),
    }
    return abstract, toc, body, refs + (note[1] if note else ""), counts


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--paper", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    figures = json.loads((args.out / "data/figures.json").read_text(encoding="utf-8"))
    figures["example"]["change"] = figures["example"]["b"] - figures["example"]["a"]
    values = read_variables(args.source / "_variables.yml")
    flatten("fig", figures, values)

    paper_out = args.out / "paper"
    paper_out.mkdir(parents=True, exist_ok=True)
    abstract, toc, body, refs, counts = paper_body((args.paper / "paper.html").read_text(encoding="utf-8"), args.source, paper_out)
    pdf = paper_out / "the-lines-moved-too-paper.pdf"
    shutil.copyfile(args.paper / "paper.pdf", pdf)
    print(counts)
    values |= {f"paper.{k}": str(v) for k, v in counts.items()}
    values["paper.pdf-mb"] = f"{pdf.stat().st_size / 1e6:.0f}"
    values["ai"] = AI
    values["rise"] = re.search(r"const RISE = ([\d.]+);", (args.out / "scene.mjs").read_text(encoding="utf-8"))[1]
    blocks, sizes = story_blocks(figures, refs)
    values |= blocks

    meters = "".join(
        f" .{name} {{ --size: {number(values[key]):.1f}%; }}"
        for name, key in (("lm-m1", "sens.rz-max"), ("lm-m2", "sens.placebo-f2-max"), ("lm-m3", "sens.placebo-f1-max")))
    three = "/projects/30-day-map-challenge-explorer/three/"
    extra = (f'\n    <script type="importmap">{{ "imports": {{ "three": "{three}build/three.module.js", "three/addons/": "{three}examples/jsm/" }} }}</script>'
             '\n    <script type="module" src="story.mjs"></script>')
    story = fill((HERE / "story.tmpl").read_text(encoding="utf-8").rstrip(), values)
    result = page(TITLE, DESCRIPTION, f"{SITE}/{SLUG}/", story, CLASS_CSS + "\n      " + sizes + meters, "Article", CARD_ALT, DATE, extra)
    (args.out / "index.html").write_text(result, encoding="utf-8", newline="\n")

    paper = f"""<main id="main" class="lm lm-paper-page">
      <header class="lm-paper-head">
        <p class="eyebrow"><a href="../">{TITLE}</a> | Working paper</p>
        <h1>{PAPER_TITLE}</h1>
        <p>Brian Busch. Text of October 15, 2026.</p>
        <div class="lm-notice">
          <p><strong>This is a working paper. It is not peer reviewed.</strong> {AI}</p>
          <p>The text below is the full paper. A dagger (†) marks a reference that no metadata service or official page confirmed.</p>
        </div>
        <div class="lm-buttons"><a class="lm-button" href="the-lines-moved-too-paper.pdf">Open the PDF</a><a class="lm-button is-plain" href="../">See the maps and the story</a></div>
      </header>
      <div class="lm-paper-grid">
        <nav class="lm-toc" aria-label="Contents of the paper"><details open><summary>Contents</summary>{toc.strip()}</details></nav>
        <script>if (matchMedia("(max-width: 900px)").matches) document.querySelector(".lm-toc details").open = false;</script>
        <article class="lm-full">
          <h2 id="abstract">Abstract</h2>
          <p>{abstract}</p>
{body.strip()}
        </article>
      </div>
    </main>"""
    result = page(PAPER_TITLE, PAPER_DESCRIPTION, f"{SITE}/{SLUG}/paper/", paper, ".lm-tracts { color: inherit; }", "ScholarlyArticle", CARD_ALT, DATE)
    (paper_out / "index.html").write_text(result, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
