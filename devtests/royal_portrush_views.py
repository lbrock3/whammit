# Screenshots of the enhanced graphics in the real game: tee shots on several
# holes, an approach, a putt with the contour grid, and the classic look.
import asyncio, sys
from playwright.async_api import async_playwright
SH = "/home/claude/shots/rp_v_"
SETUP = """async ([hole, mode, ballFrac, club]) => {
  const { CLUBS, PUTTER } = await import('/shared/physics.js');
  const S = __fairway, st = S.state, p = st.players[st.turn];
  S.holeIdx = hole; S.hole = S.course.hole(hole); S.hole.pin = S.hole.pins[0]; st.pin = S.hole.pin; S.overhead = null;
  const [tx, ty] = S.hole.tee, [px, py] = S.hole.pin;
  let bx = tx + (px - tx) * ballFrac, by = ty + (py - ty) * ballFrac;
  if (mode === 'putt') { bx = px + 4; by = py - 9; }
  p.ball = [bx, by]; st.hole = hole;
  S.aimYaw = Math.atan2(px - bx, py - by); S.aimDist = mode === 'putt' ? Math.hypot(px - bx, py - by) : null;
  S.club = mode === 'putt' ? PUTTER - 1 : club;
  S.turnKey = JSON.stringify([st.hole, p.id, p.ball, p.strokes]);
  const t0 = performance.now();
  if (mode === 'game') { window.__fairwaySetupTurn(p); return Math.round(performance.now() - t0); }
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v' }));
  return Math.round(performance.now() - t0);
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await (await b.new_context(viewport={"width": 1280, "height": 960})).new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "404" not in m.text else None)
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path=SH + "title.png")
        await pg.select_option("#course", "royal_portrush.json"); await pg.wait_for_timeout(2500); await pg.screenshot(path=SH + "title.png")
        await pg.fill("#names", "Leon"); await pg.click("#btn-create"); await pg.wait_for_selector("#lobby-code:not(:empty)"); await pg.click("#btn-start")
        await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=30000)
        await pg.screenshot(path=SH + "tee1.png")
        for name, args in [("01_tee", [0, "game", 0, 1]), ("05_tee", [4, "game", 0, 1]), ("06_tee", [5, "game", 0, 4]), ("07_tee", [6, "game", 0, 1]), ("05_appr", [4, "game", 0.55, 7]), ("18_appr", [17, "game", 0.55, 7]), ("02_tee", [1, "game", 0, 1])]:
            ms = await pg.evaluate(SETUP, args); await pg.wait_for_timeout(400)
            await pg.screenshot(path=SH + name + ".png"); print(name, "render ms", ms)
        await pg.evaluate("localStorage.setItem('fw386-gfx', 'classic')")
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
