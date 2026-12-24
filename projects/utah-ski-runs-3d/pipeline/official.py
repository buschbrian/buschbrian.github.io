# Compares the resorts' own run lists with OpenStreetMap.   python3 official.py
#
# Reads official-lists.json (names and ratings as the resorts give them), lines.json (for the run index) and
# ../data/runs.json (for our pitches). Writes the "resorts" and "runs" parts of official.json. The "shape" part comes from shape.py.
import json, re
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path
from statistics import median

HERE = Path(__file__).parent
STEP = {"easy": 1, "intermediate": 2, "double-blue": 2.5, "advanced": 3, "expert": 4}
# Different spellings that the rules below do not find, OpenStreetMap name first.
ALIAS = {
  "alta": {"Three Bears": "3 Bears"},
  "snowbird": {"West 2nd Short": "W. 2nd Short", "West 2nd South Long": "W. 2nd Long", "Get Serious Chute #1": "Get Serious Chutes", "Get Serious Chute #2": "Get Serious Chutes", "Get Serious Chute #3": "Get Serious Chutes"},
  "snowbasin": {"LMM": "Lower Moose Mound", "Mt. Ogden Road": "Mt. Ogden Bowl Road", "Willow Springs": "Willow"},
  "park-city": {"100 turns": "One Hundred Turns", "Red Pine Chute": "Red Pine Chutes"},
  "deer-valley": {"Kabob": "Kebob", "Daly Chute 1": "Daly Chutes", "Daly Chute 4": "Daly Chutes", "Daly Chute 6": "Daly Chutes", "Daly Chute 7": "Daly Chutes"},
  "powder-mountain": {"3 Mile": "Amy's 3 Mile"},
  "sundance": {"Beyond the Edge": "Warren Miller's Beyond The Edge", "Jaime's": "Jamie's Run", "Outlaw": "Outlaw Trail"},
  "cherry-peak": {"Sunscream": "Sunscreen"},
}
# Same name, but probably not the same thing on the ground: a terrain park, and a second "Dead Horse". Left out of the comparison.
DOUBTFUL = {("powder-mountain", "Boarder Cross", "expert"), ("powder-mountain", "Dead Horse", "advanced")}
PARTS = {"upper", "lower", "middle", "mid"}
SIDES = {"east", "west", "north", "south", "access", "return", "bowl", "chute", "chutes", "bypass", "ridge", "gully", "face", "cutoff", "short", "long", "traverse", "road", "park", "junior", "secret", "apron", "split"}


def words(name):
  name = re.sub(r"\(.*?access\)", "", name.lower().replace("’", "'")).replace("&", "and").replace("street", "st").replace("mountain", "mtn")
  return [w for w in re.sub(r"[^a-z0-9 ]+", "", name.replace("-", " ").replace("/", " ")).split() if w != "the"]


def key(name):
  w = words(name)
  return "".join(x for x in w if x not in PARTS), " ".join("middle" if x == "mid" else x for x in w if x in PARTS), {x for x in w if x in SIDES or x.isdigit()}


# Returns the official names for one OpenStreetMap name, and how they were matched.
def match(slug, name, official):
  if name in ALIAS.get(slug, {}):
    return [ALIAS[slug][name]], "spelling"
  base, part, sides = key(name)
  keys = {n: key(n) for n in official}
  same = [n for n, k in keys.items() if k[0] == base]
  exact = [n for n in same if keys[n][1] == part]
  if exact:
    return exact, "same"
  if same:
    return same, "part"          # one of the two names has an upper, middle or lower part that the other lacks
  near = sorted(((SequenceMatcher(None, base, k[0]).ratio(), n) for n, k in keys.items() if k[1:] == (part, sides)), reverse=True)
  return ([near[0][1]], "spelling") if near and near[0][0] >= .82 else ([], None)


def main():
  lists = json.loads((HERE / "official-lists.json").read_text())
  packed = json.loads((HERE / "../data/runs.json").read_text())
  columns = packed["columns"]
  measured = {r["slug"]: [dict(zip(columns, row)) for row in r["runs"]] for r in packed["resorts"]}
  seen, runs, resorts = defaultdict(int), {}, {}
  for index, (slug, name, rating, *_) in json.loads((HERE / "lines.json").read_text())["runs"].items():
    run = measured[slug][seen[slug]]
    seen[slug] += 1
    if (run["name"], run["rating"]) != (name, rating):
      raise ValueError(f"{index} {slug} {name} is not {run['name']}")
    official = {}
    for kind, names in lists[slug]["runs"].items():
      for n in names.split("|"):
        official.setdefault(n, []).append(kind)
    names, how = match(slug, name, official) if name else ([], None)
    ratings = sorted({r for n in names for r in official[n] if r != "unrated"}, key=STEP.get)
    runs[index] = {"resort": slug, "name": name, "osm": rating, "official_name": names, "match": how, "official": ratings, "pitch": run["pitch"]}

  for slug, source in lists.items():
    mine = [r for r in runs.values() if r["resort"] == slug]
    top = max(STEP.get(k, 0) for k in source["runs"])
    for r in mine:
      r["steps"] = None
      if (slug, r["name"], r["osm"]) in DOUBTFUL:
        r["doubtful"] = True
      elif len(r["official"]) == 1:
        # A resort without a double black cannot disagree about one, and a double blue agrees with a blue.
        r["steps"] = min(STEP[r["osm"]], top) - STEP[r["official"][0]]
        if abs(r["steps"]) == .5 and r["osm"] == "intermediate":
          r["steps"] = 0
    # The resort's own ladder: the middle pitch of its runs in each class.
    pitches = defaultdict(list)
    for r in mine:
      if r["steps"] is not None and r["pitch"] is not None:
        pitches[r["official"][0]].append(r["pitch"])
    ladder = {k: round(median(v), 1) for k, v in sorted(pitches.items(), key=lambda kv: STEP[kv[0]]) if len(v) >= 3}
    for r in mine:
      if r["steps"]:
        ours = r["osm"] if STEP[r["osm"]] <= top else "advanced"
        a, b = ladder.get(r["official"][0]), ladder.get(ours)
        if a is not None and b is not None and r["pitch"] is not None:
          gap = abs(r["pitch"] - b) - abs(r["pitch"] - a)
          r["fits"] = "either" if abs(gap) < 2 else "official" if gap > 0 else "osm"
    rated = [r for r in mine if r["steps"] is not None]
    used = {n for r in mine for n in r["official_name"]}
    names = [n for v in source["runs"].values() for n in v.split("|")]
    resorts[slug] = {
      **{k: v for k, v in source.items() if k != "runs"},
      "osm_runs": len(mine), "osm_named": sum(bool(r["name"]) for r in mine), "official_names": len(set(names)),
      "matched": sum(bool(r["match"]) for r in mine), "rated": len(rated), "agree": sum(r["steps"] == 0 for r in rated),
      "osm_harder": sum(r["steps"] > 0 for r in rated), "osm_easier": sum(r["steps"] < 0 for r in rated), "two_steps_or_more": sum(abs(r["steps"]) >= 2 for r in rated),
      "osm_expert_where_official_has_no_such_class": sum(r["osm"] == "expert" for r in rated) if top < 4 else 0,
      "ladder": ladder,
      "only_official": sorted(set(names) - used), "only_osm": sorted({r["name"] for r in mine if r["name"] and not r["match"]}),
    }

  path = HERE / "official.json"
  shape = json.loads(path.read_text()).get("shape") if path.exists() else None
  about = "Official ratings and names against OpenStreetMap. Runs are keyed by index in lines.json. steps is the OpenStreetMap rating minus the official one, in classes. fits says which rating is nearer to the middle pitch of the resort's own class; either means within 2 degrees. doubtful marks a name match that is probably wrong."
  rows = ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False)}" for k, v in runs.items())
  path.write_text(f'{{"about":{json.dumps(about)},\n"resorts":{json.dumps(resorts, ensure_ascii=False, indent=1)},\n"shape":{json.dumps(shape, ensure_ascii=False)},\n"runs":{{\n{rows}}}}}\n')

  print(f"{'resort':16} runs named match rated agree   %  harder easier 2+  ladder")
  for slug, r in resorts.items():
    print(f"{slug:16} {r['osm_runs']:4} {r['osm_named']:5} {r['matched']:5} {r['rated']:5} {r['agree']:5} {100 * r['agree'] / r['rated']:4.0f} {r['osm_harder']:6} {r['osm_easier']:6} {r['two_steps_or_more']:3}  {r['ladder']}")
  return runs, resorts


if __name__ == "__main__":
  main()
