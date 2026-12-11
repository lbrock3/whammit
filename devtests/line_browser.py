import asyncio, time
from playwright.async_api import async_playwright
CL = [300,250,228,212,198,188,178,167,156,145,133,120,95,75,30]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:3111"); await pg.wait_for_timeout(800)
        await pg.fill("#names", "Leon"); await pg.select_option("#difficulty", "wuss")
        await pg.click("#btn-create"); await pg.wait_for_selector("#lobby-code:not(:empty)"); await pg.click("#btn-start")
        await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        async def ready():
            await pg.wait_for_function("""() => { const S = __fairway; return S.state && S.state.phase !== 'playing' ||
               (S.myPids.has(S.state.turn) && !S.anim && !(S.banner && S.banner[2]) && !S.shotFired); }""", timeout=60000)
        async def swing(power):
            await pg.keyboard.press("Space"); await asyncio.sleep(power / 85)
            await pg.keyboard.press("Space"); await asyncio.sleep(power * (1 + max(0, power - 100) / 40) / 150)
            await pg.keyboard.press("Space")
        for shot in range(6):
            await ready()
            info = await pg.evaluate("""() => { const S = __fairway, p = S.state.players[S.state.turn], [bx,by] = p.ball, [px,py] = S.hole.pin;
                return {club: S.club, d: Math.hypot(px-bx, py-by), dh: S.hole.heightAt(px,py)-S.hole.heightAt(bx,by), phase: S.state.phase}; }""")
            if info["phase"] != "playing": break
            if info["club"] >= 14:
                await pg.wait_for_timeout(1200); await pg.screenshot(path="/home/claude/shots/web_contours.png"); print("club:", await pg.evaluate("__fairway.club")); await pg.keyboard.press("l"); await pg.wait_for_timeout(1200)
                await pg.screenshot(path="/home/claude/shots/web_puttline.png")
                line = await pg.evaluate("({p: __fairway.puttLine.power, yaw: __fairway.puttLine.yaw, holed: __fairway.puttLine.holed})")
                print("line:", line)
                await pg.evaluate(f"__fairway.aimYaw = {line['yaw']}")       # aim on the ring, as a player would click it
                await swing(line["p"] * 100)
                await pg.wait_for_function("window.__fairway.banner && window.__fairway.banner[2]", timeout=30000)
                print("result:", await pg.evaluate("__fairway.banner[0]"))
                break
            power = min(100, (info["d"] + info["dh"]) / CL[info["club"]] * 100)
            await swing(power)
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
