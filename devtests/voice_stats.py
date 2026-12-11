import asyncio
from playwright.async_api import async_playwright
URL = "http://localhost:3111"
STATS = """async () => { const v = window.__voiceRef, out = [];
  for (const p of v.peers.values()) {
    const st = await p.pc.getStats(); let rx = 0, tx = 0, lvl = null;
    st.forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') { rx += r.bytesReceived; lvl = r.audioLevel; }
                      if (r.type === 'outbound-rtp' && r.kind === 'audio') tx += r.bytesSent; });
    out.push({peer: p.name, state: p.pc.connectionState, bytesIn: rx, bytesOut: tx, rtpLevel: lvl, analyserLevel: +p.level.toFixed(3), talking: v.status().others[0]?.talking}); }
  return out; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome",
            args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        A, B = [await (await b.new_context(permissions=["microphone"])).new_page() for _ in range(2)]
        await A.goto(URL); await A.wait_for_timeout(600)
        await A.fill("#names", "Leon"); await A.click("#btn-create"); await A.wait_for_selector("#lobby-code:not(:empty)")
        code = await A.text_content("#lobby-code")
        await B.goto(f"{URL}/?room={code}"); await B.wait_for_timeout(600); await B.fill("#names", "Buddy"); await B.click("#btn-join"); await B.wait_for_timeout(500)
        await A.click("#btn-voice"); await A.wait_for_timeout(300); await B.click("#btn-voice"); await A.wait_for_timeout(4000)
        print("A:", await A.evaluate(STATS)); print("B:", await B.evaluate(STATS))
        await B.click("#btn-mute"); await A.wait_for_timeout(1500)
        print("after B mutes -> A sees:", await A.inner_text("#voice-status"))
        await B.click("#btn-voice"); await A.wait_for_timeout(800)
        print("after B leaves voice -> A sees:", await A.inner_text("#voice-status"), "| A peers:", await A.evaluate("window.__voiceRef.peers.size"))
        await b.close()
asyncio.run(main())
