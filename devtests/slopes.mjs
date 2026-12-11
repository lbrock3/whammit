import fs from "node:fs";
import { Course, GREEN, RES } from "../shared/course.js";
const c = new Course(JSON.parse(fs.readFileSync("courses/pinecrest_hollow.json")), { colors: false });
for (let i = 0; i < c.length; i++) {
  const h = c.hole(i); const sl = [];
  for (let r = 0; r < h.rows; r++) for (let col = 0; col < h.cols; col++) if (h.terrain[r * h.cols + col] === GREEN) {
    const [gx, gy] = h.gradientAt((col + .5) / RES, (r + .5) / RES); sl.push(Math.hypot(gx, gy) * 100);
  }
  sl.sort((a, b) => a - b);
  const [gx, gy] = h.greenCenter, ring = [];
  for (let a = 0; a < 6.28; a += 0.5) ring.push(h.heightAt(gx + Math.cos(a) * 26, gy + Math.sin(a) * 26));
  console.log(`hole ${i + 1}: green slope median ${sl[sl.length >> 1].toFixed(1)}%  90th pct ${sl[Math.floor(sl.length * .9)].toFixed(1)}%  max ${sl.at(-1).toFixed(1)}% | green ${(h.heightAt(gx, gy)*3).toFixed(0)} ft vs ring ${(Math.min(...ring)*3).toFixed(0)}..${(Math.max(...ring)*3).toFixed(0)} ft`);
}
