"""Play the live city scene without a provider, including the reduced-motion path."""
from pathlib import Path
import os
import re
import subprocess
from playwright.sync_api import expect, sync_playwright

server = subprocess.Popen(["node", "--input-type=module", "-e", """
import {playServer} from './apps/gateway/src/play.ts';
const server = playServer("mock", async () => {throw Error("No model calls expected")});
server.listen(0,"127.0.0.1",()=>console.log(server.address().port));
"""], stdout=subprocess.PIPE, text=True)
try:
    url = "http://127.0.0.1:" + server.stdout.readline().strip()
    Path("output/ui").mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        video = {"record_video_dir":"output/ui","record_video_size":{"width":1280,"height":760}} if os.environ.get("CITY_VIDEO") else {}
        page = browser.new_page(viewport={"width":1280,"height":760}, **video)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.get_by_role("button", name="City", exact=True).click()
        city = page.get_by_role("region", name="City map")
        def button(name):
            return city.get_by_role("button", name=name, exact=True)
        def capture(name):
            page.screenshot(path="output/ui/"+name+".png")
        canvas = city.locator("canvas")
        expect(canvas).to_be_visible()
        station = button("Juniper Station")
        expect(station).to_be_in_viewport()
        page.wait_for_timeout(800)
        capture("port")
        station.click()
        board = city.get_by_role("region", name="Juniper Station")
        expect(board).to_contain_text("Arriving", timeout=12000)
        page.wait_for_timeout(500)
        capture("station")
        expect(board).to_contain_text("Boarding", timeout=15000)
        page.wait_for_timeout(1700)
        capture("train")
        expect(board).to_contain_text("Departing", timeout=15000)
        page.wait_for_timeout(1350)
        button("Back to map").click()
        expect(station).to_be_in_viewport()
        page.wait_for_timeout(500)
        before = button("Studio").bounding_box()
        button("Zoom in").click()
        expect(button("Zoom out")).to_be_enabled()
        page.mouse.move(450, 280)
        page.mouse.down()
        page.mouse.move(580, 350, steps=9)
        page.mouse.up()
        assert button("Studio").bounding_box()["x"] > before["x"] + 55
        button("Show whole city").click()
        city.get_by_role("button", name=re.compile("^Next week")).click()
        expect(city.locator(".change")).to_contain_text("$75")
        expect(page.get_by_test_id("cash")).to_have_text("$2,425")
        page.wait_for_timeout(650)
        capture("port-night")
        page.emulate_media(reduced_motion="reduce")
        page.set_viewport_size({"width":390,"height":844})
        station.click()
        expect(board).to_contain_text("Motion off")
        frame = canvas.evaluate("c=>c.toDataURL()")
        page.wait_for_timeout(350)
        assert canvas.evaluate("c=>c.toDataURL()") == frame
        capture("station-mobile")
        button("Back to map").click()
        for name in ("Lot 01", "Lot 02", "Games", "Health", "Retail", "Social", "IT apps", "Learning"):
            expect(button(name)).to_be_in_viewport()
        button("Health").click()
        expect(city.get_by_role("heading", name="Clover Clinic")).to_be_visible()
        button("Close property").click()
        button("Studio").click()
        expect(city).not_to_be_visible()
        assert not errors, errors
        page.close()
        if page.video:
            page.video.save_as("output/ui/juniper.webm")
            page.video.delete()
        browser.close()
        print("Station motion, platform stop, camera, weekly ledger, narrow layout and reduced motion passed")
finally:
    server.terminate()
    server.wait()

