#!/bin/sh
# The USGS elevation models for the block and the land around it. Needs GDAL.
set -e
cd "$NARROWS_WORK/src"
export GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR
B=/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation
P=$B/1m/Projects/UT_ZionNP_QL2_2016/TIFF/USGS_one_meter
gdalwarp -q -overwrite -te 326400 4127600 328400 4131100 -tr 1 1 -r near -co COMPRESS=DEFLATE ${P}_x32y413_UT_ZionNP_QL2_2016.tif ${P}_x32y414_UT_ZionNP_QL2_2016.tif dem1.tif
gdalwarp -q -overwrite -t_srs EPSG:26912 -te 318400 4119500 336400 4139500 -tr 10 10 -r bilinear -co COMPRESS=DEFLATE $B/13/TIFF/current/n38w113/USGS_13_n38w113.tif $B/13/TIFF/current/n38w114/USGS_13_n38w114.tif dem10.tif
