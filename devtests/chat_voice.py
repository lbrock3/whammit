import asyncio
from playwright.async_api import async_playwright
URL = "http://localhost:3111"; SH = "/home/claude/shots/web_"
STATS = """async () => { const out = [];
  for (const p of window.__voice.peers.values()) {
    const st = await p.pc.getStats(); let rx = 0, tx = 0;
    st.forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') rx += r.bytesReceived; if (r.type === 'outbound-rtp' && r.kind === 'audio') tx += r.bytesSent; });
    out.push({name: p.name, state: p.pc.connectionState, rx, tx, level: +p.level.toFixed(3)}); }
  return out; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome",
            args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        ctxs = [await b.new_context(viewport={"width": 960, "height": 720}, permissions=["microphone"]) for _ in range(2)]
        A, B = [await c.new_page() for c in ctxs]
        errs = []
        for pg, n in ((A, "A"), (B, "B")): pg.on("pageerror", lambda e, n=n: errs.append(f"{n}: {e}"))
        # expose the voice object for stats
        for pg in (A, B):
            await pg.add_init_script("window.addEventListener('load', () => {});")
        await A.goto(URL); await A.wait_for_timeout(800)
        await A.fill("#names", "Leon"); await A.click("#btn-create"); await A.wait_for_selector("#lobby-code:not(:empty)")
        code = await A.text_content("#lobby-code")
        await B.goto(f"{URL}/?room={code}"); await B.wait_for_timeout(800)
        await B.fill("#names", "Buddy"); await B.click("#btn-join"); await B.wait_for_timeout(600)
        # lobby chat
        await B.fill("#lobby-chat-input", "Hey Leon, ready to lose?"); await B.press("#lobby-chat-input", "Enter")
        await A.wait_for_timeout(400)
        await A.fill("#lobby-chat-input", "Fore!"); await A.click("#btn-lobby-send"); await A.wait_for_timeout(400)
        print("A lobby chat:", await A.inner_text("#lobby-chat"))
        # voice
        await A.click("#btn-voice"); await A.wait_for_timeout(500); await B.click("#btn-voice"); await A.wait_for_timeout(3000)
        for pg in (A, B):
            await pg.evaluate("() => { window.__voice = window.__voiceRef; }")
        print("A voice status:", await A.inner_text("#voice-status"), "| B:", await B.inner_text("#voice-status"))
        await A.screenshot(path=SH + "lobby_voice.png")
        # start the game and chat in game
        await A.click("#btn-start")
        await A.wait_for_function("window.__fairway.view && window.__fairway.mode==='play'", timeout=20000)
        await B.wait_for_function("window.__fairway.view && window.__fairway.mode==='play'", timeout=20000)
        await A.wait_for_timeout(3500)
        await B.keyboard.press("t"); await B.wait_for_timeout(200)
        print("chat box opened on B:", await B.is_visible("#chat-input"), "| value after pressing t:", repr(await B.input_value("#chat-input")))
        await B.keyboard.type("Nice drive... into the trees"); await B.keyboard.press("Enter"); await A.wait_for_timeout(500)
        await A.screenshot(path=SH + "game_chat_voice.png")
        # mute on B shows on A
        await B.evaluate("() => {}")
        await B.click("#game", position={"x": 200, "y": 470 * 720 / 480 * 0 + 0}) if False else None
        print("errors:", errs or "none")
        await b.close()
asyncio.run(main())
