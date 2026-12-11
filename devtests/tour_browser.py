import asyncio
from playwright.async_api import async_playwright
URL = "http://localhost:3111"; SH = "/home/claude/shots/web_"
# plays shots from the page itself until the round (or one hole) is over
AUTOPLAY = """async (untilHoleDone) => {
  const { suggestClub, CLUBS, PUTTER, putterReach } = await import('/shared/physics.js');
  const S = window.__fairway; const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  let last = null; const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    await sleep(40);
    const st = S.state; if (!st) continue;
    if (st.phase === 'round_done') return 'round_done';
    if (st.phase === 'hole_done') { if (untilHoleDone) return 'hole_done'; if (S.isHost && last !== 'h' + st.hole && !S.anim && !(S.banner && S.banner[2])) { last = 'h' + st.hole; S.socket.emit('next'); } continue; }
    if (st.turn === null || !S.myPids.has(st.turn) || S.anim || (S.banner && S.banner[2]) || S.pending.length) continue;
    const p = st.players[st.turn], key = JSON.stringify([st.hole, p.id, p.strokes, p.ball]);
    if (key === last) continue; last = key;
    const h = S.hole, [bx, by] = p.ball, [px, py] = h.pin, d = Math.hypot(px - bx, py - by);
    const club = suggestClub(d, h.terrainAt(bx, by), false, h);
    const power = club >= PUTTER - 2 ? Math.min(1.1, d / putterReach(club, h) * 1.04) : Math.min(1, d / CLUBS[club][1]);
    S.socket.emit('shot', { pid: p.id, club, yaw: Math.atan2(px - bx, py - by), power, accuracy: (Math.random() - 0.5) * 3 });
  }
  return 'timeout';
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        A = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        B = await (await b.new_context(viewport={"width": 960, "height": 720})).new_page()
        errs = []
        for pg in (A, B): pg.on("pageerror", lambda e: errs.append(str(e)))
        # ---- 1. mulligans in a normal game
        await A.goto(URL); await A.wait_for_timeout(700)
        await A.fill("#names", "Leon"); await A.click("#btn-create"); await A.wait_for_selector("#lobby-code:not(:empty)")
        code = await A.text_content("#lobby-code")
        await B.goto(f"{URL}/?room={code}"); await B.wait_for_timeout(600); await B.fill("#names", "Buddy"); await B.click("#btn-join")
        await A.wait_for_timeout(400)
        await A.select_option("#lobby-mull", "hole1"); await B.wait_for_timeout(400)
        print("guest lobby reads:", await B.inner_text("#lobby-course-name"), "| host note:", await A.inner_text("#lobby-course-name"))
        await A.screenshot(path=SH + "mull_lobby.png")
        await A.click("#btn-start")
        for pg in (A, B): await pg.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        # Leon has the honor: hit a terrible shot (hard slice) from the page
        await A.evaluate("""(() => { const S = __fairway, st = S.state; S.socket.emit('shot', { pid: st.turn, club: 1, yaw: S.aimYaw, power: 1.0, accuracy: 25 }); })()""")
        await A.wait_for_function("__fairway.state.players[0].strokes === 1 && !__fairway.anim && __fairway.state.mulliganFor === 0", timeout=30000)
        await A.wait_for_timeout(400)
        print("after the slice: ball", await A.evaluate("__fairway.state.players[0].ball.map(v => Math.round(v))"), "| mulligan offered to Leon:", await A.evaluate("__fairway.state.mulliganFor"))
        await A.screenshot(path=SH + "mull_button.png")
        print("Buddy sees a Mulligan button? (should not):", await B.evaluate("__fairway.myPids.has(__fairway.state.mulliganFor)"))
        await A.keyboard.press("u"); await A.wait_for_timeout(800)
        st = await A.evaluate("(() => { const p = __fairway.state.players[0]; return { strokes: p.strokes, ball: p.ball.map(Math.round), turn: __fairway.state.turn, used: p.mulligans, offered: __fairway.state.mulliganFor }; })()")
        print("after U:", st, "| tee:", await A.evaluate("__fairway.hole.tee.map(Math.round)"))
        print("Buddy's view after the mulligan, Leon strokes:", await B.evaluate("__fairway.state.players[0].strokes"))
        await asyncio.gather(A.evaluate(AUTOPLAY, True), B.evaluate(AUTOPLAY, True)); await A.wait_for_timeout(1200)
        # Buddy hits too inside the autoplay on B
        await A.screenshot(path=SH + "mull_card.png")
        for pg in (A, B): await pg.evaluate("__fairway.socket.emit('leave'); sessionStorage.clear()")
        # ---- 2. tournament: Leon hosts on A, Olivia watches on B, Leon plays a full official round
        await A.goto(URL); await A.wait_for_timeout(600)
        await A.click("#btn-tours"); await A.fill("#tour-name", "Brock Family Open")
        await A.select_option("#tour-wind", "strong"); await A.select_option("#tour-greens", "fast")
        await A.screenshot(path=SH + "tour_create.png")
        await A.click("#btn-tour-create"); await A.wait_for_selector("#tour-show:not(.hidden)")
        tcode = await A.text_content("#tour-show-code")
        print("created", tcode, "|", await A.inner_text("#tour-conds"))
        link = await A.input_value("#tour-link")
        await B.goto(link); await B.wait_for_selector("#tour-show:not(.hidden)")
        print("Olivia opened the link; host controls hidden for her:", await B.is_hidden("#btn-tour-delete"))
        await A.click("#btn-tour-play"); await A.wait_for_selector("#screen-lobby:not(.hidden)")
        print("lobby note:", await A.inner_text("#lobby-tour"), "| settings hidden:", await A.is_hidden("#lobby-settings-wrap"))
        await A.screenshot(path=SH + "tour_lobby.png")
        await A.click("#btn-start")
        await A.wait_for_function("window.__fairway.view && !window.__fairway.banner", timeout=20000)
        res = await A.evaluate(AUTOPLAY, True)
        await B.wait_for_timeout(800)
        print("Olivia's board mid-round:", (await B.inner_text("#tour-board")).replace("\n", " | ").replace("\t", " "))
        res = await A.evaluate(AUTOPLAY, False)
        await A.wait_for_timeout(1500)
        print("round:", res, "| offered mulligan ever:", await A.evaluate("__fairway.state.settings.mulligans"))
        await A.screenshot(path=SH + "tour_card.png")
        # click "See the leaderboard" on the canvas
        box = await A.eval_on_selector("#game", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        btn = await A.evaluate("__fairway.hud.length")
        await A.evaluate("""(() => { const S = __fairway; })()""")
        # find the button by scanning the scorecard area: use the exported handler instead
        await A.keyboard.press("Enter")   # Enter = back to the clubhouse; then open via link to check the board
        await A.wait_for_timeout(500)
        await A.evaluate("sessionStorage.clear()"); await A.goto(link); await A.wait_for_selector("#tour-show:not(.hidden)")
        print("final board:", (await A.inner_text("#tour-board")).replace("\n", " | ").replace("\t", " "))
        print("Olivia's live board:", (await B.inner_text("#tour-board")).replace("\n", " | ").replace("\t", " "))
        await A.screenshot(path=SH + "tour_board.png")
        # Leon tries again with the same name
        await A.click("#btn-tour-play"); await A.wait_for_selector("#screen-lobby:not(.hidden)"); await A.click("#btn-start"); await A.wait_for_timeout(600)
        print("Leon again ->", await A.inner_text("#lobby-msg"))
        print("errors:", errs or "none"); await b.close()
asyncio.run(main())
