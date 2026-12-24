"""Summits read off Holmes's plates: sheet, name, column on the half-size scan, east and north of the summit.

Columns are for the Library of Congress scans at pct:50. Summits are the highest 10 m cell at the mapped name, or the
highest 90 m cell for the mountains beyond the canyon. NAD83 / UTM 12N in meters.
"""
SUBLIME = [
  ("XV", "Dragon Head", 413, 393935, 4006585), ("XV", "Isis Temple", 2140, 397675, 4000205), ("XV", "Confucius Temple", 2500, 390135, 4004635),
  ("XV", "Osiris Temple", 3053, 393205, 4000725), ("XV", "Twin Buttes", 3510, 389385, 4004055), ("XV", "Humphreys Peak", 3936, 438395, 3911645), ("XV", "Kendrick Peak", 4298, 422735, 3918665),
  ("XVI", "Sitgreaves Mountain", 432, 408605, 3911465), ("XVI", "Bill Williams Mountain", 928, 389435, 3896435), ("XVI", "Mount Floyd", 2453, 354695, 3942425),
  ("XVI", "Marsh Butte", 907, 387935, 3998045), ("XVI", "Scylla Butte", 1381, 386755, 3999605), ("XVI", "Geikie Peak", 1789, 385795, 3999485), ("XVI", "Pollux Temple", 2520, 382775, 3998125),
  ("XVI", "Scorpion Ridge", 3218, 384955, 4003885),
  ("XVII", "Mount Huethawali", 1140, 375735, 4007465), ("XVII", "Mount Trumbull", 1862, 308795, 4031435), ("XVII", "Mount Emma", 1237, 306005, 4015775), ("XVII", "Fossil Mountain", 749, 377655, 4005935),
  ("XVII", "Fan Island", 2722, 377445, 4013395),
]
ZION = [
  ("IV", "Smithsonian Butte", 355, 315205, 4109545), ("IV", "Crater Hill", 1191, 313435, 4120275), ("IV", "Wire Valley Knoll", 1779, 316245, 4113675), ("IV", "Cougar Mountain", 1696, 315215, 4124525),
  ("IV", "Mount Kinesava", 2703, 319785, 4118725), ("IV", "West Temple", 2794, 320734, 4120096), ("IV", "The Watchman", 3788, 324285, 4117205), ("IV", "Eagle Crags", 4586, 321235, 4110955),
]

# Rows of the same summits on the scans, in the same order.
SUBLIME_ROWS = [632, 681, 790, 746, 738, 606, 605, 607, 606, 604, 970, 1150, 947, 731, 1070, 695, 592, 593, 683, 835]
ZION_ROWS = [1324, 1605, 1817, 1507, 1422, 1390, 1531, 1400]
