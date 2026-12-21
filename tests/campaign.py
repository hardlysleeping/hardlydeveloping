"""Play all four commissions against a private server with an injected fake provider."""
from pathlib import Path
import os
import subprocess
import re
import json
import zipfile
from playwright.sync_api import sync_playwright, expect

server = subprocess.Popen(["node", "--input-type=module", "-e", """
import {playServer} from './apps/gateway/src/play.ts';
let calls=0;
const server=playServer('mock-only',async(url,options)=>{
  const prompt=JSON.parse(JSON.parse(options.body).messages[1].content);
  if(++calls>1)throw Error("Repeated request");
  return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({
    headline:"Fresh from the counter",feature:prompt.features[0],palette:"orchid"
  })}}],usage:{total_tokens:57}});
});
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
"""], stdout=subprocess.PIPE, text=True)

try:
    origin = "http://127.0.0.1:" + server.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.set_default_timeout(5000)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.goto(origin)
        session = page.locator('meta[name="studio-session"]').get_attribute("content")
        headers={"Origin":origin,"X-Studio-Session":session}
        denied={"id":"job_"+"a"*36,"briefId":"base.cafe","direction":"B","approve":False}
        assert page.request.post(origin+"/api/design",data=denied).status==403
        assert page.request.post(origin+"/api/design",data=denied,headers=headers).status==400
        popup = page.get_by_test_id("stage-popup")
        monitor = page.locator("dialog.viewer")
        frame = monitor.frame_locator("iframe")
        career = page.get_by_role("region", name="Studio campaign")
        for index, title in enumerate(["Early Bird", "Shift Notes", "Beacon Tap", "Bread Club"]):
            print("Playing", title, flush=True)
            career.get_by_role("button", name="Read " + title).click()
            popup.get_by_role("button", name="Accept " + title).click()
            popup.get_by_role("button", name="Open pinboard").click()
            next_day = popup.get_by_role("button", name="Next day")
            for _ in range(6):
                if not next_day.count():
                    break
                before = popup.get_by_role("progressbar").get_attribute("aria-valuenow")
                next_day.click()
                expect(popup.get_by_role("progressbar")).not_to_have_attribute("aria-valuenow", before)
            popup.get_by_role("button", name=re.compile("^B ·")).click()
            if index == 0:
                popup.locator("details.ai summary").click()
                with page.expect_request("**/api/design") as request:
                    popup.get_by_role("button", name="Approve one paid DeepSeek call").click()
                expect(popup.locator("details.ai")).to_contain_text("57 tokens")
                assert page.request.post(origin+"/api/design",data=request.value.post_data_json,headers=headers).status==409
                page.reload()
                page.get_by_test_id("stage-pinboard").click()
                expect(popup.locator("details.ai summary")).to_contain_text("Design B ready")
            popup.get_by_role("button", name="Try on monitor").click()
            expect(monitor).to_be_visible()
            if index in (0, 3):
                frame.get_by_role("button", name="Lowest price first").press("Enter")
                expect(frame.locator("li").first).to_contain_text("$5" if not index else "$4")
                if index == 0:
                    frame.get_by_role("searchbox").fill("citrus")
                    expect(frame.locator("li:visible")).to_have_count(1)
            elif index == 1:
                frame.get_by_placeholder("New task").fill("Open shop")
                frame.get_by_role("button", name="Add").press("Enter")
                frame.get_by_role("checkbox").press("Space")
                expect(frame.locator("#done")).to_contain_text("Open shop")
            else:
                hit = frame.get_by_role("button", name="Hit")
                hit.press("Enter")
                frame.get_by_role("button", name="Decoy").press("Enter")
                expect(frame.locator("output")).to_have_text("0 / 5")
                for _ in range(5):
                    hit.press("Enter")
                expect(frame.locator("output")).to_have_text("You win!")
            chosen = monitor.locator("iframe").get_attribute("srcdoc")
            monitor.get_by_role("button", name="Close").click()
            popup.get_by_role("button", name="Create starter & review").click()
            approve = popup.get_by_role("button", name=re.compile("^Approve ver_"))
            expect(approve).to_contain_text("-2")
            assert popup.locator("iframe").get_attribute("srcdoc") == chosen
            approve.click()
            popup.get_by_role("button", name=re.compile("^Deliver & settle")).click()
            if index != 3:
                expect(popup).to_contain_text("Delivered & settled")
                page.keyboard.press("Escape")
                page.reload()
                page.get_by_test_id("stage-monitor").click()
                expect(monitor.locator("iframe")).to_have_attribute("srcdoc",chosen)
                monitor.get_by_role("button", name="View other design").click()
                expect(monitor.locator("iframe")).not_to_have_attribute("srcdoc",chosen)
                monitor.get_by_role("button", name="Close").click()
            expect(career).to_contain_text(f"{index+1} / 4 shipped")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        results=page.get_by_test_id("campaign-results")
        expect(results).to_be_visible()
        expect(results).to_contain_text("$3,950 earned")
        expect(results).to_contain_text("90% quality")
        Path("output/ui").mkdir(parents=True,exist_ok=True)
        page.screenshot(path="output/ui/campaign.png", animations="disabled")
        with page.expect_download() as dl:
            results.get_by_role("button", name=re.compile("Early Bird")).click()
        with zipfile.ZipFile(dl.value.path()) as archive:
            assert b"Fresh from the counter" in archive.read("index.html")
            assert b"mock-only" not in archive.read("index.html")
            assert json.loads(archive.read("manifest.json"))["provenance"]["source"] == "ai-assisted"
        results.get_by_role("button",name="Keep playing").click()
        page.reload()
        career.get_by_role("button",name=re.compile("View results")).click()
        results.get_by_role("button",name="Start a new run").click()
        expect(career).to_contain_text("0 / 4 shipped")
        page.reload()
        expect(career).to_contain_text("0 / 4 shipped")
        page.get_by_role("button", name="Portfolio · All saved designs").click()
        expect(page.locator(".archive-item")).to_have_count(8)
        assert not errors, errors
        browser.close()
finally:
    server.terminate()
    server.wait()
print("Four-client campaign, design choices, mock AI, saved variants, ZIP, results and replay passed")
