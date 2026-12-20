"""Run in the Day 11 source folder. Write the five park grids to a tar stream."""
import io
import sys
import tarfile

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
existing, natural, terrain = [
    gdal.Open(name) for name in (
        "CONUS_L50dBA_sumDay_exi.tif", "CONUS_sumDay_L50dBA_nat.tif",
        "3dep-200m-day11-page.tif",
    )
]
grid = existing.GetGeoTransform()
assert grid == natural.GetGeoTransform() and grid[1] == -grid[5] == 270
target = existing.GetSpatialRef()
assert target.IsSame(natural.GetSpatialRef())
parks = ogr.Open("nps_boundary_utah_parks.geojson")
layer = parks.GetLayer()
source = layer.GetSpatialRef()
source.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
transform = osr.CoordinateTransformation(source, target)

with tarfile.open(fileobj=sys.stdout.buffer, mode="w|") as archive:
    for park in layer:
        shape = park.GetGeometryRef().Clone()
        shape.Transform(transform)
        west, east, south, north = shape.GetEnvelope()
        x, y = int((west-grid[0])/270)-10, int((grid[3]-north)/270)-10
        w, h = int((east-west)/270)+22, int((north-south)/270)+22
        left, top = grid[0]+270*x, grid[3]-270*y
        polygons = ogr.GetDriverByName("Memory").CreateDataSource("")
        boundary = polygons.CreateLayer("park", target)
        feature = ogr.Feature(boundary.GetLayerDefn())
        feature.SetGeometry(shape)
        boundary.CreateFeature(feature)
        mask = gdal.GetDriverByName("MEM").Create("", w, h, 1, gdal.GDT_Byte)
        mask.SetGeoTransform((left,270,0,top,0,-270))
        mask.SetSpatialRef(target)
        gdal.RasterizeLayer(mask, [1], boundary, burn_values=[1])
        inside = mask.ReadAsArray().astype(bool)
        dem = gdal.Warp("", terrain, format="MEM", dstSRS=target.ExportToWkt(),
                        outputBounds=(left,top-h*270,left+w*270,top),
                        width=w, height=h, resampleAlg="bilinear").ReadAsArray()
        a, b = [r.ReadAsArray(x,y,w,h) for r in (natural, existing)]
        assert dem.min()>0 and dem.max()<5000
        assert all(t[inside].min()>0 and t[inside].max()<100 for t in (a,b))
        delta = (b-a)[inside]
        code = park["UNIT_CODE"]
        print(code,w,h,inside.sum(),delta.min(),np.median(delta),delta.max(),
              (delta>=6).sum(),a[inside].min(),b[inside].max(),file=sys.stderr)
        # Each plane follows the north to south row order of the sound grid.
        # Keep the original float values so rounding cannot move a cell across a threshold.
        data = np.array([w, h], dtype="<u2").tobytes()
        data += np.rint(dem).astype("<u2").tobytes()
        data += np.stack((a[inside], b[inside])).astype("<f4").tobytes()
        data += np.packbits(inside).tobytes()
        info = tarfile.TarInfo(code+"-f32.bin")
        info.size = len(data)
        archive.addfile(info, io.BytesIO(data))
