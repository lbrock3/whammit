// Photo objects: pictures a course builder user imported (a tree, a sign, a statue...), cut out
// of their background and stored in the course file as small PNGs (spec.images: id -> data URL).
// Holes place them like trees ([x, y, height, radius, PHOTO, id]) and both renderers draw them as
// standing pictures, the way the game draws its own trees.
const PICS = new Map();      // id -> { w, h, data: Uint8ClampedArray (RGBA) }
const SPRITES = new Map();   // id -> the enhanced renderer's sprite { w, h, levels }

export async function loadPhotos(spec) {
  const imgs = (spec && spec.images) || {};
  await Promise.all(Object.entries(imgs).map(([id, url]) => PICS.has(id) ? null : addPhoto(id, url).catch(() => null)));
}
export async function addPhoto(id, url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const cv = document.createElement("canvas");
  cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const g = cv.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height);
  PICS.set(id, { w: d.width, h: d.height, data: d.data });
  SPRITES.delete(id);
}
export const photoPic = (id) => PICS.get(id) || null;

// the enhanced renderer's format: colours 0-255 and alpha 0-1 as floats, with a mip chain
export function photoSprite(id) {
  if (SPRITES.has(id)) return SPRITES.get(id);
  const p = PICS.get(id);
  if (!p) return null;
  const { w, h } = p, d = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { d[i * 4] = p.data[i * 4]; d[i * 4 + 1] = p.data[i * 4 + 1]; d[i * 4 + 2] = p.data[i * 4 + 2]; d[i * 4 + 3] = p.data[i * 4 + 3] / 255; }
  const levels = [{ w, h, d }];
  let cur = levels[0];
  while (cur.w > 4 && cur.h > 4) {
    const nw = cur.w >> 1, nh = cur.h >> 1, nd = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = ((y * 2 + oy) * cur.w + x * 2 + ox) * 4, al = cur.d[i + 3];
        r += cur.d[i] * al; g += cur.d[i + 1] * al; b += cur.d[i + 2] * al; a += al;
      }
      const i = (y * nw + x) * 4;
      if (a > 0) { nd[i] = r / a; nd[i + 1] = g / a; nd[i + 2] = b / a; }
      nd[i + 3] = a / 4;
    }
    cur = { w: nw, h: nh, d: nd }; levels.push(cur);
  }
  const sp = { w, h, levels };
  SPRITES.set(id, sp);
  return sp;
}
