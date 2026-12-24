"""The map frame, the rock groups and the names of their map symbols, shared by the other scripts."""
WEST, SOUTH, EAST, NORTH = 470000, 4261300, 557000, 4347600  # NAD83 / UTM 12N, meters
# The fold is fitted on a wider area, so the edges of the frame have ground on both sides.
WIDE = (470000, 4261300, 576000, 4362000)

# From the bottom up. Symbols are per map, because two maps can use one symbol for different rock.
GROUPS = [
  ("Permian rocks", {"srd": "Pk Pwr Pec P", "hun": "Pk Pcc"}),
  ("Moenkopi Formation", {"srd": "TRms TRmt TRmb TRmm TRmu TRm", "sal": "TRmm TRms TRmt TRmb TRm", "hun": "TRm"}),
  ("Chinle Formation", {"srd": "TRcu TRcl TRc", "sal": "TRcu TRcl TRc", "hun": "TRc"}),
  ("Wingate Sandstone", {"srd": "JTRw", "sal": "JTRw", "hun": "TRw"}),
  ("Kayenta Formation", {"srd": "Jk", "sal": "Jk", "hun": "TRk"}),
  ("Navajo Sandstone", {"srd": "Jn Jnl", "sal": "Jn Jnb", "hun": "JTRn"}),
  ("Carmel Formation", {"srd": "Jcl Jcu Jc", "sal": "Jcl Jcb Jcg Jt Jc", "hun": "Jc"}),
  ("Entrada Sandstone", {"srd": "Je Jes Jee", "sal": "Je", "hun": "Je"}),
  ("Curtis and Summerville Formations", {"srd": "Jct Js", "sal": "Jct Js", "hun": "Jcu Js"}),
  ("Morrison Formation", {"srd": "Jms Jmb Jmt Jm", "sal": "Jms Jmb Jmt Jmst", "hun": "Jmbb Jms", "man": "Jmbb Jms"}),
  ("Cedar Mountain and Dakota Formations", {"srd": "Kcmu Kcmb Kd", "sal": "Kd Kcm Kcr Kcb Kcs", "hun": "Kdc", "man": "Kdc"}),
  ("Lower Mancos Shale and Ferron Sandstone", {"srd": "Kmt Kmjl Kmju Kmj Kmf", "sal": "Kmt Kmf", "hun": "Kmt Kmf", "man": "Kmt Kmfl Kmfm Kmfu"}),
  ("Upper Mancos Shale", {"srd": "Kmb Kmbs", "sal": "Kmb Kmbu Kme Kmel", "hun": "Kmbg Kmel Kmem", "man": "Kmbg Kmel Kmem Kmeu Kmm"}),
  ("Mesaverde Group", {"sal": "Ksp Kbh Kc Kpr", "hun": "Ksp Kbh Kc Kpr", "man": "Ksp Kbh Kc Kpr"}),
  ("North Horn Formation and Flagstaff Limestone", {"sal": "TKn Tf", "hun": "TKn Tf", "man": "TKn Tf"}),
]
LOOSE, DIKES, WATER = 15, 16, 17  # sand, gravel and landslides, then young igneous rock, then water
MAPS = {
  "srd": ("GIS_maps/SanRafaelDesert_M-267DM.zip", "SanRafaelDesert_GeologicUnits.shp"),
  "sal": ("gis_maps/salina3060_ofr-642.zip", "EastHalfOfSalina30x60_GeologicUnits_20160627.shp"),
  "hun": ("GIS_maps/Huntington3060.zip", "geounits.shp"),
  "man": ("GIS_maps/Manti3060.zip", "geounits.shp"),
}


def code(name, symbol):
  for i, (_, symbols) in enumerate(GROUPS):
    if symbol in symbols.get(name, "").split():
      return i
  if symbol == "water":
    return WATER
  if symbol in ("Ts", "bs", "bmb", "Mr"):
    return DIKES
  if symbol.startswith("Q"):
    return LOOSE
  raise ValueError((name, symbol))
