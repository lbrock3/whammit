import asyncio
from playwright.async_api import async_playwright
SH = "/home/claude/shots/web_"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        errs = []
        # 1) mid-swing on the tee, Big Dawwg, with the Devastator faked on to see the red club name
        pg = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(800)
        await pg.fill("#names", "Leon"); await pg.select_option("#difficulty", "bigdawwg")
        await pg.click("#btn-create"); await pg.wait_for_selector("#lobby-code:not(:empty)"); await pg.click("#btn-start")
        await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        await pg.keyboard.press("Space"); await pg.wait_for_timeout(int(1000 * 108 / 85))
        await pg.keyboard.press("Space"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + "hud_swing.png")
        await pg.wait_for_timeout(2000)
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)   # opens the menu when idle
        await pg.screenshot(path=SH + "hud_menu.png")
        # 2) phone held sideways
        ph = await (await b.new_context(viewport={"width": 844, "height": 390}, is_mobile=True, has_touch=True)).new_page()
        ph.on("pageerror", lambda e: errs.append(str(e)))
        await ph.goto("http://localhost:3111"); await ph.wait_for_timeout(800)
        await ph.fill("#names", "Leon"); await ph.click("#btn-create"); await ph.wait_for_selector("#lobby-code:not(:empty)")
        await ph.screenshot(path=SH + "hud_phone_lobby.png")
        await ph.click("#btn-start")
        await ph.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        await ph.screenshot(path=SH + "hud_phone.png")
        # tap the gauge three times (touch)
        box = await ph.eval_on_selector("#game", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        gx, gy = box[0] + box[2] * 556 / 640, box[1] + box[3] * 380 / 480
        await ph.touchscreen.tap(gx, gy); await ph.wait_for_timeout(900)
        await ph.touchscreen.tap(gx, gy); await ph.wait_for_timeout(600)
        await ph.touchscreen.tap(gx, gy); await ph.wait_for_timeout(400)
        print("phone swing:", await ph.evaluate("({state: __fairway.swing.state, power: Math.round(__fairway.swing.power), fired: __fairway.shotFired})"))
        print("fonts loaded:", await ph.evaluate("document.fonts.check('600 10px Inter') && document.fonts.check('700 10px \"Space Grotesk\"')"))
        print("errors:", errs or "none")
        await b.close()
asyncio.run(main())
