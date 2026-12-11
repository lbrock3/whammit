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
        print("window hidden at start:", await A.evaluate("document.getElementById('chatwin').classList.contains('hidden')"))
        # Buddy opens chat with T and sends two messages
        await B.keyboard.press("t"); await B.wait_for_timeout(200)
        print("B window open + focused:", await B.evaluate("!document.getElementById('chatwin').classList.contains('hidden') && document.activeElement.id === 'cw-input'"))
        await B.keyboard.type("Nice drive... into the trees"); await B.keyboard.press("Enter")
        await B.keyboard.type("Your honor, Leon"); await B.keyboard.press("Enter")
        await A.wait_for_timeout(500)
        print("A unread badge:", await A.evaluate("window.__fairway && document.getElementById('cw-unread').textContent"))
        await A.screenshot(path=SH + "chatwin_toast.png")
        # A clicks the Chat button on the canvas (bottom centre)
        box = await A.eval_on_selector("#game", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        L = lambda x, y: (box[0] + box[2] * x / 640, box[1] + box[3] * y / 480)
        await A.mouse.click(*L(318 - (4 * 52 + 15) / 2 + 26, 460)); await A.wait_for_timeout(300)
        print("A window open:", await A.evaluate("!document.getElementById('chatwin').classList.contains('hidden')"),
              "| log:", await A.inner_text("#cw-log"))
        # drag the window to the top middle, then resize it bigger
        hb = await A.eval_on_selector("#cw-head", "e => { const r = e.getBoundingClientRect(); return [r.left + 40, r.top + 10]; }")
        await A.mouse.move(*hb); await A.mouse.down(); await A.mouse.move(hb[0] + 60, hb[1] - 250, steps=8); await A.mouse.up()
        gb = await A.eval_on_selector("#cw-grip", "e => { const r = e.getBoundingClientRect(); return [r.left + 8, r.top + 8]; }")
        await A.mouse.move(*gb); await A.mouse.down(); await A.mouse.move(gb[0] + 90, gb[1] + 60, steps=8); await A.mouse.up()
        await A.fill("#cw-input", "Fore!"); await A.press("#cw-input", "Enter"); await A.wait_for_timeout(400)
        r1 = await A.eval_on_selector("#chatwin", "e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }")
        print("A window moved/resized to:", r1)
        await A.screenshot(path=SH + "chatwin_open.png")
        # typing in chat must not swing the club
        print("swing still idle after typing:", await A.evaluate("__fairway.swing.state"))
        # minimize, get a message, check badge, then reload and check it remembers
        await A.click("#cw-min"); await A.wait_for_timeout(200)
        await B.fill("#cw-input", "Hurry up!"); await B.press("#cw-input", "Enter"); await A.wait_for_timeout(500)
        print("A minimized, badge:", await A.inner_text("#cw-unread"))
        await A.screenshot(path=SH + "chatwin_min.png")
        await A.click("#cw-min"); await A.wait_for_timeout(200)
        r2 = await A.eval_on_selector("#chatwin", "e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }")
        await A.reload(); await A.wait_for_function("window.__fairway.view", timeout=20000); await A.wait_for_timeout(800)
        r3 = await A.eval_on_selector("#chatwin", "e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }")
        print("before reload:", r2, "after reload:", r3, "| log after reload has", await A.evaluate("document.getElementById('cw-log').children.length"), "messages")
        # different window size: stays inside the game area
        await A.set_viewport_size({"width": 700, "height": 500}); await A.wait_for_timeout(300)
        print("at 700x500:", await A.eval_on_selector("#chatwin", "e => { const r = e.getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(); return {inside: r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1}; }"))
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
