# Course builder: terrain painting, elevation, azaleas, hole add/move, save, then play the copy.
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = "http://localhost:3111"
SH = "/home/claude/shots/bld_"
errors = []

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg = await (await browser.new_context(viewport={"width": 1400, "height": 950})).new_page()
        pg.on("console", lambda m: errors.append(f"console {m.type}: {m.text}") if m.type in ("error",) else None)
        pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        await pg.goto(URL); await pg.wait_for_timeout(1200)
        await pg.select_option("#course", "augusta_national.json")
        await pg.click("#btn-builder"); await pg.fill("#bld-pass", "jfmuta"); await pg.click("#bld-unlock")
        await pg.wait_for_function("document.getElementById('bld-info').textContent.includes('Hole 1')", timeout=30000)
        await pg.select_option("#bld-hole", "11")   # hole 12, Golden Bell
        await pg.wait_for_timeout(600)
        await pg.screenshot(path=SH + "1_start.png")
        box = await pg.locator("#bld-map").bounding_box()
        # world -> page coordinates through the builder's own view
        async def at(x, y):
            return await pg.evaluate(f"""(() => {{ const cv = document.getElementById('bld-map'), r = cv.getBoundingClientRect();
              const v = window.__bldView(); const px = ({x} - v.x0) * v.s, py = (v.y1 - {y}) * v.s;
              return [r.left + px / cv.width * r.width, r.top + py / cv.height * r.height]; }})()""")
        info = await pg.evaluate("window.__bldHole()")
        print("hole", info)
        W, L = info["W"], info["L"]
        gx, gy = info["green"]
        # 1. elevation: raise a mound in front of the green, drag across it
        await pg.click("[data-tab=elev]"); await pg.click("[data-tool=raise]")
        await pg.fill("#bld-size", "12"); await pg.dispatch_event("#bld-size", "input")
        h0 = await pg.evaluate(f"window.__bldH({gx}, {gy-30})")
        x, y = await at(gx - 8, gy - 30); await pg.mouse.move(x, y); await pg.mouse.down()
        for k in range(12):
            x, y = await at(gx - 8 + k * 1.5, gy - 30); await pg.mouse.move(x, y); await pg.wait_for_timeout(40)
        await pg.wait_for_timeout(500); await pg.mouse.up()
        h1 = await pg.evaluate(f"window.__bldH({gx}, {gy-30})")
        print("raise: %.2f -> %.2f yd" % (h0, h1)); assert h1 > h0 + 0.3
        # 2. paint a bunker with the brush
        await pg.click("[data-tab=terrain]"); await pg.click("[data-ter='3']")
        await pg.fill("#bld-size", "6"); await pg.dispatch_event("#bld-size", "input")
        x, y = await at(gx + 14, gy - 14); await pg.mouse.move(x, y); await pg.mouse.down()
        x, y = await at(gx + 18, gy - 10); await pg.mouse.move(x, y, steps=5); await pg.mouse.up()
        t = await pg.evaluate(f"window.__bldT({gx + 16}, {gy - 12})"); print("painted terrain", t); assert t == 3
        # 3. shape fill: a pond
        await pg.click("[data-ter='4']"); await pg.click("[data-tool=shape]")
        for (dx, dy) in [(-20, -45), (10, -45), (14, -55), (-18, -58)]:
            x, y = await at(gx + dx, gy + dy); await pg.mouse.click(x, y); await pg.wait_for_timeout(50)
        x, y = await at(gx - 20, gy - 45); await pg.mouse.click(x, y)
        t = await pg.evaluate(f"window.__bldT({gx - 3}, {gy - 51})"); print("pond", t); assert t == 4
        # 4. azaleas: a bed behind the green
        await pg.click("[data-tab=plants]"); await pg.click("[data-kind='3']"); await pg.click("[data-tool=group]")
        n0 = (await pg.evaluate("window.__bldHole()"))["azaleas"]
        await pg.fill("#bld-size", "8"); await pg.dispatch_event("#bld-size", "input")
        x, y = await at(gx - 15, gy + 22); await pg.mouse.move(x, y); await pg.mouse.down()
        x, y = await at(gx + 15, gy + 22); await pg.mouse.move(x, y, steps=12); await pg.mouse.up()
        n1 = (await pg.evaluate("window.__bldHole()"))["azaleas"]; print("azaleas", n0, "->", n1); assert n1 > n0 + 6
        await pg.click("#bld-zoom"); await pg.wait_for_timeout(200)
        await pg.screenshot(path=SH + "2_edited.png")
        await pg.click("#bld-view"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=SH + "3_elev.png")
        await pg.click("#bld-view")
        # 5. undo / redo the azaleas
        await pg.click("#bld-undo1"); n2 = (await pg.evaluate("window.__bldHole()"))["azaleas"]
        await pg.click("#bld-redo"); n3 = (await pg.evaluate("window.__bldHole()"))["azaleas"]
        print("undo/redo azaleas", n2, n3); assert n2 == n0 and n3 == n1
        # 6. game cam from the camera tool, looking at the green
        await pg.click("#bld-fit"); await pg.click("[data-tab=hole]"); await pg.click("[data-tool=camera]")
        x, y = await at(gx - 2, gy - 75); await pg.mouse.click(x, y)
        await pg.wait_for_function("document.getElementById('bld-pmsg').textContent.includes('yds')", timeout=30000)
        await pg.screenshot(path=SH + "4_cam.png")
        await pg.click("#bld-pclose")
        # 7. add a blank par 3 after hole 18, move it earlier once
        await pg.select_option("#bld-hole", "17"); await pg.wait_for_timeout(300)
        await pg.select_option("#bld-newpar", "3"); await pg.click("#bld-addhole"); await pg.wait_for_timeout(300)
        await pg.click("#bld-moveup"); await pg.wait_for_timeout(300)
        nh = await pg.evaluate("document.getElementById('bld-hole').options.length"); cur = await pg.input_value("#bld-hole")
        print("holes", nh, "current", cur); assert nh == 19 and cur == "17"
        await pg.screenshot(path=SH + "5_blank.png")
        # 8. save as a copy
        await pg.fill("#bld-copyname", "Augusta Builder Test")
        await pg.click("#bld-save")
        await pg.wait_for_function("document.getElementById('bld-msg').textContent.startsWith('Saved') || document.getElementById('bld-msg').textContent.includes('rror')", timeout=60000)
        print("save:", await pg.text_content("#bld-msg"))
        info2 = await pg.evaluate("window.__bldHole()"); print("after save, hole", info2)
        await browser.close()

asyncio.run(main())
print("errors:", errors)
