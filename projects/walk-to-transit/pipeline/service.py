"""Read a service day from the UTA schedule: every departure a rider can board, by stop and next stop.

  python service.py WORK          print the checks against the Day 7 note
"""
import collections
import csv
import itertools
from pathlib import Path
import sys

DAYS = {"weekday": ("20261105", "thursday"), "saturday": ("20261107", "saturday"), "sunday": ("20261108", "sunday")}


def rows(work, name):
  with open(Path(work) / "gtfs" / f"{name}.txt", encoding="utf-8-sig", newline="") as f:
    yield from csv.DictReader(f)


def minutes(text):
  h, m, s = text.strip().split(":")
  return int(h) * 60 + int(m) + int(s) / 60


def services(work, day):
  """Service ids that run on a day, after the added and removed dates."""
  date, weekday = DAYS[day]
  on = {r["service_id"] for r in rows(work, "calendar") if r[weekday] == "1" and r["start_date"] <= date <= r["end_date"]}
  for r in rows(work, "calendar_dates"):
    if r["date"] == date:
      (on.add if r["exception_type"] == "1" else on.discard)(r["service_id"])
  return on


def load(work, sign=lambda trip: trip["route_id"]):
  """Stops, routes, and for each day the departures {(stop, next stop): [(minute, sign), ...]}. The sign is the route by default."""
  stops = {r["stop_id"]: r for r in rows(work, "stops")}
  routes = {r["route_id"]: r for r in rows(work, "routes")}
  trips = {r["trip_id"]: r for r in rows(work, "trips")}
  running = {day: services(work, day) for day in DAYS}
  calls = collections.defaultdict(list)
  for r in rows(work, "stop_times"):
    if any(trips[r["trip_id"]]["service_id"] in on for on in running.values()):
      calls[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], r["departure_time"], r["pickup_type"]))
  out = {day: collections.defaultdict(list) for day in DAYS}
  for trip, seq in calls.items():
    seq.sort()
    t = trips[trip]
    for (_, stop, dep, pickup), (_, following, _, _) in itertools.pairwise(seq):
      if pickup == "1" or not dep.strip():
        continue
      for day, on in running.items():
        if t["service_id"] in on:
          out[day][stop, following].append((minutes(dep), sign(t)))
  for groups in out.values():
    for times in groups.values():
      times.sort()
  return stops, routes, out


def max_gap(times, w0, w1):
  """The longest wait in a window, with the last departure before it and the first after it. None without both."""
  before = [t for t in times if t <= w0]
  after = [t for t in times if t >= w1]
  if not before or not after:
    return None
  seq = sorted({max(before), min(after), *[t for t in times if w0 < t < w1]})
  return max(b - a for a, b in itertools.pairwise(seq)) if len(seq) > 1 else 0


def frequent(groups, w0, w1, limit):
  out = set()
  for (stop, _), deps in groups.items():
    gap = max_gap([t for t, _ in deps], w0, w1)
    if gap is not None and gap <= limit:
      out.add(stop)
  return out


if __name__ == "__main__":
  stops, routes, days = load(sys.argv[1])
  week = days["weekday"]
  rail = {s for (s, _), d in week.items() if any(routes[r]["route_type"] in ("0", "1", "2") for _, r in d)}
  f15, f10 = (frequent(week, 660, 840, m) for m in (15, 10))
  trax = {s for (s, _), d in week.items() if any(routes[r]["route_type"] == "0" for _, r in d)}
  print("scheduled stops", len({s for s, _ in week}), "| note 5402")
  print("within 15 min", len(f15), "| note 1022")
  print("within 10 min", len(f10), "| note 73, of them TRAX", len(f10 & trax), "| note 25")
  for day, groups in days.items():
    print(day, "stops", len({s for s, _ in groups}), "departures", sum(map(len, groups.values())),
          "first", min(d[0][0] for d in groups.values()) / 60, "last", max(d[-1][0] for d in groups.values()) / 60)
