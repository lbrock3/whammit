# Mulligan taken mid-flight with U: the shot is cut short, the ball goes back, no stroke counts.
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(1000)
        await pg.fill("#names", "Leon"); await pg.click("#btn-create")
        await pg.wait_for_selector("#lobby-code:not(:empty)")
        await pg.select_option("#lobby-course", "bowden.json"); await pg.select_option("#lobby-mull", "unlimited"); await pg.wait_for_timeout(300)
        await pg.click("#btn-start")
        await pg.wait_for_function("window.__fairway && window.__fairway.state && window.__fairway.state.phase==='playing' && !window.__fairway.anim", timeout=30000)
        await pg.wait_for_timeout(2500)
        st = lambda: pg.evaluate("(() => { const S = window.__fairway, p = S.state.players[0]; return {strokes: p.strokes, ball: p.ball, anim: !!S.anim, mull: p.mulligans}; })()")
        print("before", await st())
        await pg.keyboard.down("Space"); await pg.wait_for_timeout(1050); await pg.keyboard.up("Space")
        await pg.wait_for_function("!!window.__fairway.anim", timeout=10000)
        await pg.wait_for_timeout(500)
        mid = await st(); print("in flight", mid)
        await pg.screenshot(path="/home/claude/shots/mull_early.png")
        await pg.keyboard.press("u")
        await pg.wait_for_timeout(1500)
        after = await st(); print("after U", after)
        assert after["strokes"] == 0 and not after["anim"] and after["mull"] == 1
        print("errors", errs); await b.close()
asyncio.run(main())
