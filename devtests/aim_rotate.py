import asyncio, math
from playwright.async_api import async_playwright
URL = "http://localhost:3111"; SH = "/home/claude/shots/web_"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        A = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        W = await (await b.new_context(viewport={"width": 640, "height": 480})).new_page()
        errs = []
        for pg in (A, W): pg.on("pageerror", lambda e: errs.append(str(e)))
        await A.goto(URL); await A.wait_for_timeout(700)
        await A.fill("#names", "Leon"); await A.click("#btn-create"); await A.wait_for_selector("#lobby-code:not(:empty)")
        code = await A.text_content("#lobby-code")
        await W.goto(f"{URL}/?room={code}"); await W.wait_for_timeout(500); await W.fill("#names", "Buddy"); await W.click("#btn-join")
        await A.wait_for_timeout(400); await A.click("#btn-start")
        await A.wait_for_function("window.__fairway.view && !window.__fairway.banner && window.__fairway.myPids.has(window.__fairway.state.turn)", timeout=20000)
        await W.wait_for_function("window.__fairway.view", timeout=20000)
        box = await A.eval_on_selector("#game", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        L = lambda x, y: (box[0] + box[2] * x / 640, box[1] + box[3] * y / 480)
        deg = lambda r: round(math.degrees(r), 1)
        base = await A.evaluate("__fairway.aimYaw")
        # 1) click a spot on the small map: left side of the fairway, about 2/3 of the way up
        mr = await A.evaluate("(() => { const S = __fairway; return null; })()")
        mr = await A.evaluate("""(() => { const o = document.querySelector('#game'); return null; })()""")
        r = await A.evaluate("""(() => { const S = __fairway; const ov = S.overhead; return ov ? {w: ov.canvas.width, h: ov.canvas.height} : null; })()""")
        mx, my = 640 - r["w"] - 16, 26
        await A.mouse.click(*L(mx + r["w"] * 0.35, my + r["h"] * 0.45)); await A.wait_for_timeout(400)
        st = await A.evaluate("({dist: __fairway.aimDist && Math.round(__fairway.aimDist), yaw: __fairway.aimYaw})")
        print(f"small-map click -> aim {deg(st['yaw'] - base):+} deg from the pin line, marker {st['dist']} yds out")
        await A.screenshot(path=SH + "aim_smallmap.png")
        # 2) open the large map with its button, drag the marker
        await A.mouse.click(*L(640 - 16 - 12 + 8 - 2, 16)); await A.wait_for_timeout(300)
        r = await A.evaluate("({w: __fairway.overhead.canvas.width, h: __fairway.overhead.canvas.height, big: __fairway.bigMap})")
        print("large map:", r)
        mx = 640 - r["w"] - 16
        await A.mouse.move(*L(mx + r["w"] * 0.5, my + r["h"] * 0.6)); await A.mouse.down()
        for k in range(10): await A.mouse.move(*L(mx + r["w"] * (0.5 + k * 0.02), my + r["h"] * (0.6 - k * 0.025)))
        await A.mouse.up(); await A.wait_for_timeout(400)
        st = await A.evaluate("({dist: Math.round(__fairway.aimDist), yaw: __fairway.aimYaw})")
        print(f"large-map drag -> aim {deg(st['yaw'] - base):+} deg, marker {st['dist']} yds out")
        await A.screenshot(path=SH + "aim_bigmap.png")
        seen = await W.evaluate("({dist: __fairway.remoteAimDist && Math.round(__fairway.remoteAimDist), yaw: __fairway.remoteAim})")
        print("watcher sees marker at", seen["dist"], "yds, yaw matches:", abs(seen["yaw"] - st["yaw"]) < 1e-6)
        # 3) rotate right 6 x 15 = 90 degrees
        await A.mouse.click(*L(640 - 16 - 12 + 8 - 2, 16)); await A.wait_for_timeout(200)   # back to the small map
        for _ in range(6): await A.keyboard.press("e"); await A.wait_for_timeout(120)
        st2 = await A.evaluate("({yaw: __fairway.aimYaw, view: __fairway.viewYaw})")
        print(f"after 6 x E: turned {deg(st2['yaw'] - st['yaw']):+} deg, view faces aim: {abs(st2['yaw'] - st2['view']) < 1e-6}")
        await A.wait_for_timeout(300)
        await A.screenshot(path=SH + "aim_rotated.png")
        wv = await W.evaluate("__fairway.viewYaw")
        print("watcher's view turned too:", abs(math.atan2(math.sin(wv - st2['yaw']), math.cos(wv - st2['yaw']))) < 0.05)
        # rotate buttons on the gauge (left one = rotate left)
        await A.mouse.click(*L(556 - 60, 380 - 72 + 22)); await A.wait_for_timeout(200)
        st3 = await A.evaluate("__fairway.aimYaw")
        print(f"gauge rotate-left button: {deg(st3 - st2['yaw']):+} deg")
        # 4) face the pin
        await A.keyboard.press("f"); await A.wait_for_timeout(200)
        st4 = await A.evaluate("({yaw: __fairway.aimYaw, dist: __fairway.aimDist})")
        print(f"F -> back on the pin line: {abs(st4['yaw'] - base) < 1e-6}, marker reset: {st4['dist'] is None}")
        # menu shows the new rows
        await A.keyboard.press("Escape"); await A.wait_for_timeout(200)
        await A.screenshot(path=SH + "aim_menu.png")
        # and a shot still goes where it's aimed
        await A.keyboard.press("Escape"); await A.keyboard.press("q"); await A.keyboard.press("q")
        await A.keyboard.press("Space"); await asyncio.sleep(0.9); await A.keyboard.press("Space"); await asyncio.sleep(0.5); await A.keyboard.press("Space")
        await A.wait_for_function("window.__fairway.banner && window.__fairway.banner[2]", timeout=30000)
        print("shot result:", await A.evaluate("__fairway.banner[0]"))
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
