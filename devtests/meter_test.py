import asyncio
from playwright.async_api import async_playwright
SH = "/home/claude/shots/web_"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(1200)
        await pg.fill("#names", "Leon"); await pg.select_option("#difficulty", "bigdawwg")
        await pg.screenshot(path=SH + "title_diff.png")
        await pg.click("#btn-create"); await pg.wait_for_selector("#lobby-code:not(:empty)")
        print("lobby:", await pg.eval_on_selector_all("#lobby-players li", "e => e.map(x => x.textContent)"))
        await pg.click("#btn-start")
        await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        await pg.keyboard.press("Space"); await pg.wait_for_timeout(int(1000 * 116 / 85))   # overswing to ~116%
        await pg.keyboard.press("Space"); await pg.wait_for_timeout(250)
        await pg.screenshot(path=SH + "meter_down.png")
        await pg.wait_for_timeout(int(1000 * (116 - 35) / (150 * 1.4)))
        await pg.wait_for_function("window.__fairway.swing.pos < -3")                       # click a bit late
        await pg.keyboard.press("Space"); await pg.wait_for_timeout(150)
        await pg.screenshot(path=SH + "meter_done.png")
        sw = await pg.evaluate("({p: __fairway.swing.power, a: __fairway.swing.acc})"); print("swing", sw)
        await pg.wait_for_function("window.__fairway.banner && window.__fairway.banner[2]", timeout=20000)
        print("result banner:", await pg.evaluate("__fairway.banner[0]"))
        await pg.screenshot(path=SH + "after_slice.png")
        print("errors:", errs or "none")
        await b.close()
asyncio.run(main())
