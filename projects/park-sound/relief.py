"""Run from Day 11 source. Stream park relief and mesh samples from the Day 29 3DEP tiles."""
import gzip
import io
import sys
import tarfile

import numpy as np
from osgeo import gdal, ogr, osr
from PIL import Image

gdal.UseExceptions()
sound = gdal.Open("CONUS_L50dBA_sumDay_exi.tif")
tiles = gdal.Open("../../day29/utah-3dep-1as.vrt")
old = gdal.Open("3dep-200m-day11-page.tif")
grid = sound.GetGeoTransform()
target = sound.GetSpatialRef()
parks = ogr.Open("nps_boundary_utah_parks.geojson")
layer = parks.GetLayer()
source = layer.GetSpatialRef()
source.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
transform = osr.CoordinateTransformation(source, target)


def shade(z):
    # Blend northwest light with western fill. Local relief darkens incised valleys.
    dy, dx = np.gradient(z, 30)
    normal = np.sqrt(1 + dx*dx + dy*dy)
    light = (0.58 + 0.65*dx + 0.49*dy) / normal
    fill = (0.67 - 0.24*dx + 0.7*dy) / normal
    tone = 104 + 103*light + 37*fill
    for radius in (4, 16, 48):
        padded = np.pad(z, radius, mode="edge")
        avg = sum(padded[r:r+z.shape[0], c:c+z.shape[1]] * 0.25
                  for r, c in ((0,radius),(2*radius,radius),(radius,0),(radius,2*radius)))
        tone += np.clip((z-avg) / (radius*30), -0.38, 0.32) * 89
    return np.clip(tone, 36, 255).astype("uint8")


def put(archive, name, content):
    info = tarfile.TarInfo(name)
    info.size = len(content)
    archive.addfile(info, io.BytesIO(content))


with tarfile.open(fileobj=sys.stdout.buffer, mode="w|") as archive:
    for park in layer:
        poly = park.GetGeometryRef().Clone()
        poly.Transform(transform)
        west, east, south, north = poly.GetEnvelope()
        x, y = int((west-grid[0])/270)-10, int((grid[3]-north)/270)-10
        w, h = int((east-west)/270)+22, int((north-south)/270)+22
        left, top = grid[0]+270*x, grid[3]-270*y
        bounds = (left, top-h*270, left+w*270, top)

        def sample(src, cols, rows, pad=0):
            return gdal.Warp("", src, format="MEM", dstSRS=target.ExportToWkt(),
                             outputBounds=(bounds[0]-pad,bounds[1]-pad,bounds[2]+pad,bounds[3]+pad),
                             width=cols, height=rows, resampleAlg="bilinear",
                             errorThreshold=0, dstNodata=-9999).ReadAsArray()

        dem = sample(tiles, w*9, h*9)
        mesh = sample(tiles, w*3+1, h*3+1, 45)
        assert all(a.min()>500 and a.max()<4200 for a in (dem,mesh))
        delta = dem[4::9,4::9] - sample(old,w,h)
        code = park["UNIT_CODE"]
        print(code, dem.shape, int(dem.min()), int(dem.max()), "median offset, abs delta, p95",
              np.median(delta), np.percentile(abs(delta),[50,95]),file=sys.stderr)
        image = io.BytesIO()
        Image.fromarray(shade(dem)).save(image,format="WEBP",quality=91)
        put(archive,code+"-shade.webp",image.getvalue())
        put(archive,code+"-mesh.bin",gzip.compress(np.rint(mesh).astype("<u2").tobytes(),mtime=0))
        geom = poly.SimplifyPreserveTopology(25)
        geom.Segmentize(45)
        segments = []
        for polygon in ([geom] if geom.GetGeometryName()=="POLYGON" else geom):
            for ring in polygon:
                points = np.array(ring.GetPoints())[:,:2]
                xy = (points-[left,top]) / [90,-90]
                segments.append(np.stack((xy[:-1],xy[1:]),axis=1))
        edges = np.concatenate(segments)
        assert (edges >= 0).all() and (edges <= [3*w,3*h]).all()
        put(archive,code+"-edge.bin",gzip.compress(np.rint(edges*32).astype("<u2").tobytes(),mtime=0))
