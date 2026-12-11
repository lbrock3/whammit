import asyncio, math, json, sys, time
from playwright.async_api import async_playwright
URL = "http://localhost:3111"
SH = "/home/claude/shots/web_"
errors = []

async def state(page):
    return await page.evaluate("""() => { const S = window.__fairway; if (!S || !S.state) return null;
      const st = S.state; const t = st.turn;
      let myTurn = st.phase==='playing' && S.myPids.has(t) && !S.anim && !(S.banner && S.banner[2]) && !S.waitingShot && !S.shotFired;
      let info = null;
      if (t !== null && S.hole) { const p = st.players[t]; const [bx,by]=p.ball, [px,py]=S.hole.pin;
        info = {d: Math.hypot(px-bx,py-by), dh: S.hole.heightAt(px,py)-S.hole.heightAt(bx,by), club: S.club}; }
      return {phase: st.phase, hole: st.hole, turn: t, myTurn, info, anim: !!S.anim, busy: !!S.anim || !!(S.banner&&S.banner[2]),
              scores: st.players.map(p=>[p.name,p.scores]), mode: S.mode, swing: S.swing.state}; }""")

async def swing(page, power, carry):
    # three presses timed like a person: power, then snap
    await page.keyboard.press("Space")
    await asyncio.sleep(power / 88.0)
    await page.keyboard.press("Space")
    await asyncio.sleep(power / 150.0)
    await page.keyboard.press("Space")

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        A = await (await browser.new_context(viewport={"width": 960, "height": 720})).new_page()
        B = await (await browser.new_context(viewport={"width": 800, "height": 600})).new_page()
        for pg, nm in ((A, "A"), (B, "B")):
            pg.on("console", lambda m, nm=nm: errors.append(f"{nm} console {m.type}: {m.text}") if m.type in ("error", "warning") else None)
            pg.on("pageerror", lambda e, nm=nm: errors.append(f"{nm} pageerror: {e}"))
        await A.goto(URL); await A.wait_for_timeout(1500)
        await A.screenshot(path=SH + "title.png")
        await A.fill("#names", "Leon"); await A.click("#btn-create")
        await A.wait_for_selector("#lobby-code:not(:empty)")
        code = await A.text_content("#lobby-code"); print("code", code)
        await B.goto(f"{URL}/?room={code}"); await B.wait_for_timeout(800)
        await B.fill("#names", "Buddy"); await B.click("#btn-join")
        await A.wait_for_timeout(800)
        await A.screenshot(path=SH + "lobby.png")
        print("lobby players:", await A.eval_on_selector_all("#lobby-players li", "els => els.map(e => e.textContent)"))
        await A.click("#btn-start")
        await A.wait_for_function("window.__fairway && window.__fairway.view && window.__fairway.mode==='play'", timeout=20000)
        await B.wait_for_function("window.__fairway && window.__fairway.view && window.__fairway.mode==='play'", timeout=20000)
        await A.wait_for_timeout(1200); await A.screenshot(path=SH + "intro.png")
        shots = 0; snaps = set(); t0 = time.time(); holes_seen = set()
        CL = [300,250,228,212,198,188,178,167,156,145,133,120,95,75,30]
        while time.time() - t0 < 400:
            sa, sb = await state(A), await state(B)
            if sa and sa["phase"] == "round_done": print("ROUND DONE", sa["scores"]); break
            if sa and sa["phase"] == "hole_done" and not sa["busy"]:
                if sa["hole"] not in holes_seen:
                    holes_seen.add(sa["hole"]); print("hole", sa["hole"]+1, "A:", sa["scores"], "| B:", sb["scores"])
                    if sa["hole"] == 0: await B.screenshot(path=SH + "card_guest.png")
                    if len(holes_seen) >= 3: break
                    await A.keyboard.press("Enter")
                await asyncio.sleep(0.3); continue
            for pg, s, nm in ((A, sa, "A"), (B, sb, "B")):
                if s and s["myTurn"] and s["swing"] == "idle":
                    i = s["info"]; club = i["club"]
                    if "tee" not in snaps: snaps.add("tee"); await pg.screenshot(path=SH + "tee.png")
                    if club == 14 and "putt" not in snaps: snaps.add("putt"); await pg.screenshot(path=SH + "putt.png")
                    want = i["d"] + (i["dh"] if club != 14 else 0)
                    power = min(100, want / CL[club] * 100 * (1.04 if club == 14 else 1))
                    await swing(pg, power, CL[club]); shots += 1
                    if shots == 1: await asyncio.sleep(1.2); await pg.screenshot(path=SH + "flight.png")
                    if shots == 3:
                        other = B if pg is A else A
                        await asyncio.sleep(1.6); await other.screenshot(path=SH + "watching.png")
                    if shots == 2:
                        await asyncio.sleep(0.3); await pg.keyboard.press("m"); await asyncio.sleep(1.2); await pg.screenshot(path=SH + "map.png"); await pg.keyboard.press("m")
            await asyncio.sleep(0.15)
        print("shots", shots)
        # mobile layout check
        M = await (await browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)).new_page()
        await M.goto(URL); await M.wait_for_timeout(1500); await M.screenshot(path=SH + "phone_title.png")
        await browser.close()
    print("\n".join(errors[:20]) or "no console errors")
asyncio.run(main())
