import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        for w, h, n in ((960, 720, "desk"), (844, 390, "phone_land")):
            pg = await (await b.new_context(viewport={"width": w, "height": h})).new_page()
            await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(1300)
            print(n, await pg.title()); await pg.screenshot(path=f"/home/claude/shots/web_title_{n}.png")
        await b.close()
asyncio.run(main())
