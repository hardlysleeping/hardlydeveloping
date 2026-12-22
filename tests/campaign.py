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
  const input=JSON.parse(options.body).messages[1].content;
  if(input==="Pink social studio")return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({
    name:"Rose House",sector:"social",roof:"dome",color:"berry",floors:3
  })}}],usage:{total_tokens:41}});
  const prompt=JSON.parse(input);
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
        journal = page.get_by_role("button",name="Studio journal")
        career = page.locator(".career")
        journal.click()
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
                journal.click()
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
        city = page.get_by_role("region", name="City map")
        page.get_by_role("button",name="City",exact=True).click()
        city.get_by_role("button",name="Health",exact=True).click()
        expect(city).to_contain_text("Clover Clinic")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.screenshot(path="output/ui/city-mobile.png",animations="disabled",full_page=True)
        page.set_viewport_size({"width":1340,"height":950})
        page.mouse.move(0,0)
        page.screenshot(path="output/ui/city.png",animations="disabled")
        city.get_by_role("button",name="Lot 01").click()
        city.get_by_placeholder("A mint games studio with a dome").fill("Pink social studio")
        city.get_by_role("button",name="Approve one paid building design").click()
        expect(city).to_contain_text("41 tokens")
        page.screenshot(path="output/ui/blueprint.png",animations="disabled",full_page=True)
        city.get_by_role("button",name=re.compile("^Construct")).click()
        expect(city).to_contain_text("Open for business")
        page.reload()
        page.get_by_role("button",name="City",exact=True).click()
        city.get_by_role("button",name="Rose House · owned").click()
        city.get_by_role("button",name="Open brief").click()
        popup.get_by_role("button",name=re.compile("^Accept Post Planner")).click()
        popup.get_by_role("button",name="Open pinboard").click()
        popup.get_by_role("button",name="Next day").click()
        popup.get_by_role("button",name=re.compile("^Add to scope")).click()
        expect(popup.get_by_role("button",name=re.compile("^Add to scope"))).to_have_count(0)
        popup.get_by_role("button",name="Advance week").click()
        popup.get_by_role("button",name="Try on monitor").click()
        frame.get_by_label("Channel").select_option("Story")
        frame.get_by_placeholder("Post draft").fill("Launch")
        frame.get_by_role("button",name="Add",exact=True).press("Enter")
        frame.get_by_role("button",name="Remove",exact=True).press("Enter")
        frame.get_by_role("button",name="Undo removal").press("Enter")
        expect(frame.locator("li")).to_contain_text("Story · Launch")
        monitor.get_by_role("button",name="Close").click()
        popup.get_by_role("button",name="Create starter & review").click()
        popup.get_by_role("button",name=re.compile("^Approve ver_")).click()
        popup.get_by_role("button",name=re.compile("^Deliver & settle")).click()
        expect(popup).to_contain_text("Delivered & settled")
        page.keyboard.press("Escape")
        journal.click()
        expect(page.get_by_role("region",name="Season")).to_contain_text("1/3 shipped")
        page.get_by_role("button",name="Back to room").click()
        page.get_by_role("button",name="City",exact=True).click()
        city.get_by_role("button",name="Games",exact=True).click()
        city.get_by_role("button",name="Puzzle",exact=True).click()
        expect(city).to_contain_text("Number Trail")
        city.get_by_role("button",name=re.compile("^Buy")).click()
        expect(city).to_contain_text("2 / 8 owned")
        city.get_by_role("button",name="Open brief").click()
        popup.get_by_role("button",name=re.compile("^Accept Number Trail")).click()
        popup.get_by_role("button",name="Open pinboard").click()
        popup.get_by_role("button",name="Advance week").click()
        popup.get_by_role("button",name="Try on monitor").click()
        for _ in range(5):
            series = frame.locator("#series").inner_text().split(" · ")
            answer = 2*int(series[3])-int(series[2])
            frame.get_by_role("button",name=str(answer),exact=True).press("Enter")
        expect(frame.locator("output")).to_have_text("You win!")
        monitor.get_by_role("button",name="Close").click()
        popup.get_by_role("button",name="Create starter & review").click()
        popup.get_by_role("button",name=re.compile("^Approve ver_")).click()
        popup.get_by_role("button",name=re.compile("^Deliver & settle")).click()
        expect(popup).to_contain_text("Delivered & settled")
        page.keyboard.press("Escape")
        journal.click()
        page.locator("summary").filter(has_text="Team ·").click()
        page.get_by_role("button",name=re.compile("^Hire")).first.click()
        expect(page.locator("summary").filter(has_text="Team ·")).to_contain_text("2 staff")
        page.get_by_role("button",name="Back to room").click()
        page.get_by_role("button",name="City",exact=True).click()
        city.get_by_role("button",name="Rose House · owned").click()
        city.get_by_role("button",name=re.compile("^Assign Noor")).click()
        expect(city).to_contain_text("Noor Vega started work")
        city.get_by_role("button",name="Return to studio").click()
        page.reload()
        journal.click()
        expect(page.get_by_role("region",name="Branch jobs")).to_contain_text("Rose House · Noor Vega")
        page.get_by_role("button",name="Back to room").click()
        page.get_by_role("group",name="Time controls",exact=True).get_by_role("button",name="Advance week").click()
        page.get_by_role("button",name=re.compile("Review ready")).click()
        page.get_by_role("button",name=re.compile("^Review Post Planner")).click()
        play=page.get_by_test_id("play-project")
        play.get_by_role("button",name="Check design A").click()
        play.get_by_role("button",name=re.compile("^Ship Post Planner")).click()
        expect(play).to_contain_text("shipped")
        page.reload()
        journal.click()
        expect(page.get_by_role("region",name="Season")).to_contain_text("Season 2")
        career.get_by_role("button",name=re.compile("View results")).click()
        results.get_by_role("button",name="Start a new run").click()
        expect(career).to_contain_text("0 / 4 shipped")
        page.reload()
        journal.click()
        expect(career).to_contain_text("0 / 4 shipped")
        page.get_by_role("button", name="Portfolio · All saved designs").click()
        expect(page.locator(".archive-item")).to_have_count(14)
        assert not errors, errors
        browser.close()
finally:
    server.terminate()
    server.wait()
print("Campaign, mock AI, ZIP, custom construction, social app, puzzle, staff and restart passed")
