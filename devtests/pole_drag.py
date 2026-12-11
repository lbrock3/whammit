import asyncio
from playwright.async_api import async_playwright
CL = [300,250,228,212,198,188,178,167,156,145,133,120,95,75,30]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        ctx = await b.new_context(viewport={"width": 960, "height": 720})
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(800)
        await pg.fill("#names", "Leon"); await pg.click("#btn-create"); await pg.wait_for_selector("#lobby-code:not(:empty)")
        code = await pg.text_content("#lobby-code")
        watcher = await (await b.new_context(viewport={"width": 640, "height": 480})).new_page()
        await watcher.goto(f"http://localhost:3111/?room={code}"); await watcher.wait_for_timeout(600)
        await watcher.fill("#names", "Buddy"); await watcher.click("#btn-join"); await pg.wait_for_timeout(500)
        await pg.click("#btn-start")
        async def ready(page):
            await page.wait_for_function("""() => { const S = __fairway; return S.state && S.state.phase === 'playing' && S.view &&
               S.myPids.has(S.state.turn) && !S.anim && !(S.banner && S.banner[2]) && !S.shotFired; }""", timeout=60000)
        async def swing(page, power):
            await page.keyboard.press("Space"); await asyncio.sleep(power / 85)
            await page.keyboard.press("Space"); await asyncio.sleep(power / 150)
            await page.keyboard.press("Space")
        # play both players until Leon is putting
        STATE = """() => { const S = __fairway; if (!S.state || S.state.turn === null || !S.hole) return null;
            const p = S.state.players[S.state.turn], [bx,by] = p.ball, [px,py] = S.hole.pin;
            return {my: S.state.phase === 'playing' && S.myPids.has(S.state.turn) && !S.anim && !(S.banner && S.banner[2]) && !S.waitingShot && !S.shotFired && S.swing.state === 'idle',
                    club: S.club, d: Math.hypot(px-bx, py-by), dh: S.hole.heightAt(px,py)-S.hole.heightAt(bx,by)}; }"""
        done = False
        for _ in range(600):
            for page in (pg, watcher):
                info = await page.evaluate(STATE)
                if not info or not info["my"]: continue
                if page is pg and info["club"] >= 14: done = True; break
                pw = min(100, info["d"] / 30 * 104) if info["club"] >= 14 else min(100, (info["d"] + info["dh"]) / CL[info["club"]] * 100)
                await swing(page, pw)
            if done: break
            await asyncio.sleep(0.2)
        await pg.wait_for_timeout(600)
        box = await pg.eval_on_selector("#game", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        L = lambda x, y: (box[0] + box[2] * x / 640, box[1] + box[3] * y / 480)
        print("pole before:", await pg.evaluate("({dist: +__fairway.aimDist.toFixed(1)})"))
        # drag the pole from the green near the hole to a spot left of it
        await pg.mouse.move(*L(320, 150)); await pg.mouse.down()
        for k in range(12): await pg.mouse.move(*L(320 - k * 9, 150 + k * 6))
        await pg.mouse.up(); await pg.wait_for_timeout(500)
        after = await pg.evaluate("({dist: +__fairway.aimDist.toFixed(1), yaw: +__fairway.aimYaw.toFixed(3)})")
        print("pole after drag:", after)
        await pg.screenshot(path="/home/claude/shots/web_pole_drag.png")
        seen = await watcher.evaluate("({dist: __fairway.remoteAimDist && +__fairway.remoteAimDist.toFixed(1), yaw: __fairway.remoteAim && +__fairway.remoteAim.toFixed(3)})")
        print("watcher sees:", seen)
        await watcher.screenshot(path="/home/claude/shots/web_pole_watcher.png")
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
