#!/bin/sh
# Downloads the public sources into an empty work folder outside the repository.
# Usage: sh download.sh <work folder>
set -e
jobs=
mkdir -p "$1/osm" "$1/census" "$1/ground"
for s in utah nevada arizona colorado new-mexico idaho wyoming; do
  curl -sSfL -o "$1/osm/$s.osm.pbf" "https://download.geofabrik.de/north-america/us/$s/$s-261225.osm.pbf" & jobs="$jobs $!"
done
curl -sSfL -o "$1/census/tl_2020_49_tabblock20.zip" "https://www2.census.gov/geo/tiger/TIGER2020/TABBLOCK20/tl_2020_49_tabblock20.zip" & jobs="$jobs $!"
# California needs only the main roads in the strip that the time grid reaches.
curl -sSf -A "map-data-script/1.0" -o "$1/osm/california.osm.xml" --data-urlencode 'data=[out:xml][timeout:180];way["highway"~"^(motorway|trunk|primary)$"](33.4,-119,39,-114.1);(._;>;);out;' https://overpass-api.de/api/interpreter & jobs="$jobs $!"
# 3DEP elevation at 1/240 degree, about 400 meters, in two halves.
for half in "west -118.2,33.6,-111.4,43.0" "east -111.4,33.6,-104.6,43.0"; do
  set -- "$1" $half
  curl -sSfG -o "$1/ground/$2.tif" "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage" \
    -d "bbox=$3" -d bboxSR=4269 -d imageSR=4269 -d size=1632,2256 -d format=tiff -d pixelType=F32 -d interpolation=RSP_BilinearInterpolation -d f=image & jobs="$jobs $!"
done
for job in $jobs; do wait "$job"; done
