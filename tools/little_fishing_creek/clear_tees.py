# Little Fishing Creek: clears the trees the photo put on or just in front of the tee boxes
# (within 12 yds of a tee, or within 6 yds of the first 60 yds of the line from it).
import json, math, sys
P = sys.argv[1] if len(sys.argv) > 1 else 'courses/little_fishing_creek.json'
c = json.load(open(P)); n0 = 0
for h in c['holes']:
    line = [h['tee']] + h.get('route', []) + [h['green']['center']]
    def bad(t):
        x, y, _, r = t[:4]
        for tx, ty in {tuple(v) for v in h.get('tees', {}).values()} | {tuple(h['tee'])}:
            if math.hypot(x - tx, y - ty) < 12 + r: return True
            ax, ay = line[1] if len(line) > 1 else line[-1]
            dx, dy = ax - tx, ay - ty; L = math.hypot(dx, dy) or 1
            s = ((x - tx) * dx + (y - ty) * dy) / L
            if 0 < s < 60 and abs((x - tx) * dy - (y - ty) * dx) / L < 6 + r: return True
        return False
    before = len(h['extra_trees']); h['extra_trees'] = [t for t in h['extra_trees'] if not bad(t)]; n0 += before - len(h['extra_trees'])
print('removed', n0)
json.dump(c, open(P, 'w'), separators=(',', ':'))
