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
        await A.wait_for_timeout(500); await A.click("#btn-start")
        for pg in (A, B): await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        box = await A.eval_on_selector("#game", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        L = lambda x, y: (box[0] + box[2] * x / 640, box[1] + box[3] * y / 480)
        # A opens the window first, then switches to fading lines in the menu
        await A.keyboard.press("t"); await A.wait_for_timeout(200); await A.keyboard.press("Escape"); await A.wait_for_timeout(200)
        await A.mouse.click(*L(403, 460)); await A.wait_for_timeout(250)
        await A.screenshot(path=SH + "chatstyle_menu.png")
        await A.mouse.click(*L(320, 56 + 30 + 7 * 28 + 11)); await A.wait_for_timeout(250)
        print("style:", await A.evaluate("__fairway.chatStyle"), "| window hidden:", await A.evaluate("document.getElementById('chatwin').classList.contains('hidden')"))
        await A.mouse.click(*L(320, 56 + 30 + 9 * 28 + 11)); await A.wait_for_timeout(200)   # Close
        # Buddy (window style) sends; A sees fading lines
        await B.keyboard.press("t"); await B.wait_for_timeout(150)
        for t in ("Nice drive... into the trees", "Your honor, Leon"): await B.keyboard.type(t); await B.keyboard.press("Enter")
        await A.wait_for_timeout(600); await A.screenshot(path=SH + "chatstyle_lines.png")
        # A presses T: one-line box, focused; types and sends
        await A.keyboard.press("t"); await A.wait_for_timeout(200)
        print("box shown + focused:", await A.evaluate("!document.getElementById('chatline').classList.contains('hidden') && document.activeElement.id === 'cl-input'"))
        await A.keyboard.type("Fore! Watch this one"); await A.wait_for_timeout(100)
        await A.screenshot(path=SH + "chatstyle_typing.png")
        await A.keyboard.press("Enter"); await B.wait_for_timeout(500)
        print("box hidden after send:", await A.evaluate("document.getElementById('chatline').classList.contains('hidden')"),
              "| B got:", (await B.inner_text("#cw-log")).splitlines()[-1], "| swing:", await A.evaluate("__fairway.swing.state"))
        # Esc cancels without sending
        await A.keyboard.press("t"); await A.wait_for_timeout(150); await A.keyboard.type("never mind"); await A.keyboard.press("Escape"); await B.wait_for_timeout(400)
        print("Esc cancelled:", "never mind" not in await B.inner_text("#cw-log"), "| hidden:", await A.evaluate("document.getElementById('chatline').classList.contains('hidden')"))
        # lines fade after ~10 s
        await A.wait_for_timeout(11000); await A.screenshot(path=SH + "chatstyle_faded.png")
        # remembered after reload, then switch back to the window
        await A.reload(); await A.wait_for_function("window.__fairway.view", timeout=20000); await A.wait_for_timeout(600)
        print("after reload:", await A.evaluate("__fairway.chatStyle"), "| window hidden:", await A.evaluate("document.getElementById('chatwin').classList.contains('hidden')"))
        await A.mouse.click(*L(403, 460)); await A.wait_for_timeout(200); await A.mouse.click(*L(320, 56 + 30 + 7 * 28 + 11)); await A.wait_for_timeout(200)
        await A.mouse.click(*L(320, 56 + 30 + 9 * 28 + 11)); await A.wait_for_timeout(150); await A.keyboard.press("t"); await A.wait_for_timeout(200)
        print("back to window:", await A.evaluate("__fairway.chatStyle"), "| window open + focused:", await A.evaluate("!document.getElementById('chatwin').classList.contains('hidden') && document.activeElement.id === 'cw-input'"))
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
