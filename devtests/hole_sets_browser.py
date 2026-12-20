# Lobby: pick holes (all ticked to start, untick some), the joiner sees them, the round starts on the first picked hole,
# and the scorecard shows the real hole numbers.
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        A = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        B = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []
        for pg in (A, B): pg.on("pageerror", lambda e: errs.append(str(e)))
        await A.goto("http://localhost:3111"); await A.wait_for_timeout(1000)
        await A.fill("#names", "Leon"); await A.click("#btn-create")
        await A.wait_for_selector("#lobby-code:not(:empty)"); code = await A.text_content("#lobby-code")
        await A.select_option("#lobby-course", "bowden.json"); await A.wait_for_timeout(300)
        await A.select_option("#lobby-holes", "pick"); await A.wait_for_timeout(600)
        n = await A.evaluate("document.querySelectorAll('#lobby-pick input:checked').length"); print("ticked to start:", n)
        for h in [1, 2, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 17, 18]:
            await A.click(f"#lobby-pick input[value='{h}']"); await A.wait_for_timeout(60)
        await A.wait_for_timeout(400)
        await A.screenshot(path="/home/claude/shots/holes_lobby.png")
        await B.goto(f"http://localhost:3111/?room={code}"); await B.wait_for_timeout(800)
        await B.fill("#names", "Olivia"); await B.click("#btn-join"); await B.wait_for_timeout(800)
        print("Olivia sees:", await B.text_content("#lobby-course-name"))
        await A.click("#btn-start")
        await A.wait_for_function("window.__fairway && window.__fairway.state && window.__fairway.state.phase==='playing'", timeout=30000)
        st = await A.evaluate("(() => { const s = window.__fairway.state; return { hole: s.hole + 1, holes: s.holes.map(i => i + 1), pars: s.pars }; })()")
        print("round:", st)
        await A.wait_for_timeout(3500); await A.keyboard.press("Tab"); await A.wait_for_timeout(400)
        await A.screenshot(path="/home/claude/shots/holes_card.png")
        print("errors", errs); await b.close()
asyncio.run(main())
