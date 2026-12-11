import asyncio
from playwright.async_api import async_playwright
URL = "http://localhost:3111"; SH = "/home/claude/shots/web_"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        A = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        B = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []
        for pg in (A, B): pg.on("pageerror", lambda e: errs.append(str(e)))
        await A.goto(URL); await A.wait_for_timeout(700)
        await A.fill("#names", "Leon"); await A.click("#btn-create"); await A.wait_for_selector("#lobby-code:not(:empty)")
        code = await A.text_content("#lobby-code")
        await B.goto(f"{URL}/?room={code}"); await B.wait_for_timeout(600); await B.fill("#names", "Buddy"); await B.click("#btn-join")
        await A.wait_for_timeout(500)
        print("host sees selects:", await A.is_visible("#lobby-wind"), "| guest sees selects:", await B.is_visible("#lobby-wind"))
        print("wind options:", await A.eval_on_selector_all("#lobby-wind option", "o => o.map(x => x.textContent)"))
        await A.select_option("#lobby-wind", "gale"); await A.select_option("#lobby-greens", "tournament"); await B.wait_for_timeout(500)
        print("guest reads:", await B.inner_text("#lobby-course-name"))
        await A.screenshot(path=SH + "conditions_host.png"); await B.screenshot(path=SH + "conditions_guest.png")
        await A.click("#btn-start")
        for pg in (A, B): await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        print("in game:", await A.evaluate("JSON.stringify(__fairway.state.settings)"), "wind mph", await A.evaluate("__fairway.state.windMph"),
              "| greenMu A/B", await A.evaluate("__fairway.hole.greenMu"), await B.evaluate("__fairway.hole.greenMu"))
        # remembered for the next game this person hosts
        print("saved:", await A.evaluate("localStorage.getItem('fw386-conditions')"))
        # put the current player's ball on the green to see the putting display
        await A.evaluate("""(() => { const s = __fairway, p = s.state.players[s.state.turn]; const [x, y] = s.hole.pin; p.ball = [x + 3, y - 7]; p.lie = 2; })()""")
        for pg in (A, B):
            await pg.evaluate("""(() => { const s = __fairway, p = s.state.players[s.state.turn]; const [x, y] = s.hole.pin; p.ball = [x + 3, y - 7]; p.lie = 2; })()""")
        turnPage = A if await A.evaluate("__fairway.myPids.has(__fairway.state.turn)") else B
        await turnPage.evaluate("window.__setupTurnForTest && window.__setupTurnForTest()")
        await turnPage.wait_for_timeout(300)
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
