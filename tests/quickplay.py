"""Guided game, with a mock OpenAI-compatible Manifest endpoint."""
from pathlib import Path
import os
import re
import subprocess
from playwright.sync_api import expect, sync_playwright

server = subprocess.Popen(["node", "--input-type=module", "-e", """
import {playServer} from './apps/gateway/src/play.ts';
// Keep the fake provider deterministic without real cooldown delays.
let clock=Date.now();
Date.now=()=>clock;
const endpoint="http://mock.invalid/v1/chat/completions";
const server=playServer("mock-private-key",async(url,options)=>{
  clock+=4000;
  const body=JSON.parse(options.body);
  const prompt=JSON.parse(body.messages[1].content);
  const edits={
    "Make it cozy":["Good mornings start here","Warm bread and a warm welcome"],
    "Make it bold":["Warm bread and a warm welcome","Big flavor all day"],
    "Add a price filter":["Big flavor all day","Big flavor under seven"]
  };
  if(prompt.edit==="Invalid reply")return Response.json({});
  if(prompt.edit==="Keep it")edits[prompt.edit]=[prompt.current.headline,prompt.current.headline];
  if(prompt.edit && edits[prompt.edit]?.[0]!==prompt.current?.headline)throw Error("Missing context");
  if(url!==endpoint||options.headers.Authorization!=="Bearer mock-private-key"||
     body.model!=="auto"||"thinking" in body||options.redirect!=="error")throw Error();
  return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({
    headline:edits[prompt.edit]?.[1]??"Good mornings start here",
    feature:prompt.edit==="Add a price filter"?"budget":"search",palette:"ocean"
  })}}],usage:{total_tokens:44}});
},endpoint);
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
"""], stdout=subprocess.PIPE, text=True)
try:
    origin = "http://127.0.0.1:" + server.stdout.readline().strip()
    Path("output/ui").mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin)
        card = page.get_by_test_id("play-project")
        expect(card).to_contain_text("Early Bird")
        expect(page.locator(".connected")).to_contain_text("Manifest / auto")
        assert "mock-private-key" not in page.content()
        page.get_by_test_id("stage-phone").wait_for()
        page.screenshot(path="output/ui/quick-start.png", animations="disabled")
        card.get_by_role("button", name="Switch job").click()
        expect(card).to_contain_text("Shift Notes")
        page.reload()
        card.get_by_role("button", name=re.compile("^Rush")).click()
        expect(card).to_contain_text("$765")
        card.get_by_role("button", name=re.compile("^Balanced")).click()
        card.get_by_role("button", name=re.compile("^Build Early Bird")).click()
        expect(page.get_by_test_id("cash")).to_have_text("$2,670")
        bug=page.get_by_role("button",name="Catch bug for a quality boost")
        expect(bug).to_be_visible()
        page.screenshot(path="output/ui/debug.png",animations="disabled")
        bug.click()
        expect(card).to_contain_text("92% quality")
        sample = card.frame_locator('iframe[title="Design thumbnail"]')
        expect(sample.get_by_test_id("hours")).to_be_visible()
        card.get_by_role("button", name=re.compile("^B ·")).click()
        expect(sample.get_by_role("button", name="Lowest price first")).to_be_visible()
        card.get_by_role("button", name=re.compile("^A ·")).click()
        card.get_by_role("button", name="Approve one paid Manifest call").click()
        expect(card).to_contain_text("44 tokens")
        page.reload()
        expect(card).to_contain_text("Design A ready")
        page.set_viewport_size({"width": 360, "height": 800})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.screenshot(path="output/ui/quick-design.png", animations="disabled")
        card.get_by_role("button", name="Try on monitor").click()
        dialog = page.locator("dialog.viewer")
        expect(dialog.frame_locator("iframe").locator(".tagline")).to_have_text("Good mornings start here")
        dialog.get_by_role("button", name="Close").click()
        notes=card.get_by_label("Design notes")
        edit=card.get_by_role("button",name=re.compile("^Approve one paid Manifest edit"))
        def revise(text):
            notes.fill(text)
            with page.expect_response("**/api/design") as response:
                edit.click()
            return response.value.status
        assert revise("Make it cozy")==200
        expect(sample.locator(".tagline")).to_have_text("Warm bread and a warm welcome")
        assert revise("Make it bold")==200
        expect(card).to_contain_text("late fee risk")
        page.reload()
        expect(card).to_contain_text("late fee risk")
        assert revise("Invalid reply")==502
        expect(card).to_contain_text("unchanged")
        expect(sample.locator(".tagline")).to_have_text("Big flavor all day")
        assert revise("Keep it")==200
        expect(card).to_contain_text("No changes returned")
        expect(page.locator(".hud")).to_contain_text("Day 3")
        notes.fill("Add a price filter")
        edit.scroll_into_view_if_needed()
        page.screenshot(path="output/ui/revision.png",animations="disabled")
        assert revise("Add a price filter")==200
        expect(card).to_contain_text("1 day spent")
        expect(page.locator(".hud")).to_contain_text("Day 4")
        page.reload()
        expect(sample.get_by_role("button",name="Under $7")).to_be_visible()
        expect(sample.locator(".tagline")).to_have_text("Big flavor under seven")
        card.get_by_role("button", name="Try on monitor").click()
        expect(dialog.frame_locator("iframe").locator(".tagline")).to_have_text("Big flavor under seven")
        dialog.get_by_role("button", name="Close").click()
        card.get_by_role("button", name="Check design A").click()
        card.get_by_role("button", name=re.compile("^Ship Early Bird")).click()
        expect(card).to_contain_text("Early Bird shipped")
        expect(card).to_contain_text("Shift Notes")
        expect(page.get_by_test_id("cash")).to_have_text("$3,324.50")
        expect(page.locator(".victory")).to_contain_text("SHIPPED")
        page.screenshot(path="output/ui/shipped.png",animations="disabled")
        card.get_by_role("button",name=re.compile("RP · Research")).click()
        lab=page.get_by_role("dialog",name="Studio research")
        expect(lab).to_contain_text("1 RP")
        assert lab.evaluate("el=>el.scrollWidth<=el.clientWidth")
        page.screenshot(path="output/ui/research.png",animations="disabled")
        lab.get_by_role("button",name="Workshop upgrade for 1 RP").click()
        expect(lab).to_contain_text("Workshop · Lv 1")
        expect(lab.get_by_role("button",name="Art direction upgrade for 1 RP")).to_be_disabled()
        page.reload()
        page.get_by_role("button",name="Studio journal").click()
        page.get_by_role("button",name="✦ Research · 0 RP available").click()
        expect(lab).to_contain_text("Workshop · Lv 1")
        assert not errors, errors
        browser.close()
finally:
    server.terminate()
    server.wait()
print("Guided build, mock Manifest, design reload, preview, shipment and payout passed")
