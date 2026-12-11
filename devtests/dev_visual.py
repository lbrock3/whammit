import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(1000)
        await pg.fill("#names", "Leon"); await pg.click("#btn-create")
        await pg.wait_for_selector("#lobby-code:not(:empty)"); await pg.click("#btn-start")
        await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        # without the unlock, club cycling must skip the Devastator
        clubs = []
        for _ in range(3):
            await pg.keyboard.press("ArrowUp"); clubs.append(await pg.evaluate("__fairway.club"))
        print("cycling up from Driver without unlock ->", clubs)
        # pretend this player birdied the last hole (visual check of the client only)
        await pg.evaluate("""() => { const S = __fairway; S.state.players[S.state.turn].devastator = true;
            S.devBanner = ['Leon earned the DEVASTATOR for this hole!', 5]; S.club = 1; }""")
        await pg.keyboard.press("ArrowUp"); print("with unlock, up from Driver ->", await pg.evaluate("__fairway.club"))
        await pg.wait_for_timeout(200); await pg.screenshot(path="/home/claude/shots/web_devastator.png")
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
