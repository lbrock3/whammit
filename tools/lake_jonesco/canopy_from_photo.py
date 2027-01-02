# The USGS NAIP server was down, so the tree photo is made from the Esri photo instead: a 4-band
# (R, G, B, stand-in near-infrared) TIFF for import_course.py --canopy --canopy-auto.  Vegetation
# (greener than it is red) gets a bright "infrared", so it passes the importer's NDVI test; ponds,
# roofs, roads and bare ground don't.  The importer then separates trees from turf by how much darker
# and more textured they are than this photo's own fairways.
import cv2, numpy as np, tifffile, sys
src, water, out = sys.argv[1:4]
bgr = cv2.imread(src).astype(np.float32)
b, g, r = bgr[..., 0], bgr[..., 1], bgr[..., 2]
veg = (g > r * 1.02) & (g > b * 1.05)
nir = np.where(veg, np.minimum(255, r * 1.7 + 25), r * 0.9)
w = np.load(water) > 0
nir[w] = r[w] * 0.8
tifffile.imwrite(out, np.dstack([r, g, b, nir]).clip(0, 255).astype(np.uint8))
print("vegetation", round(veg.mean(), 3))
