"""Dialogue pipeline and Wailer feed journey with a mock provider and offline fallback."""
from pathlib import Path
import os
import re
import subprocess
from playwright.sync_api import expect, sync_playwright

server = subprocess.Popen(
    [
        "node",
        "--input-type=module",
        "-e",
        """
import {playServer} from './apps/gateway/src/play.ts';
// Keep the fake provider deterministic without real cooldown delays.
let clock=Date.now();
Date.now=()=>clock;
const endpoint="http://mock.invalid/v1/chat/completions";
const wait=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
const server=playServer("mock-private-key",async(url,options)=>{
  clock+=4000;
  const body=JSON.parse(options.body);
  if(url!==endpoint||options.headers.Authorization!=="Bearer mock-private-key"||
     body.model!=="auto"||"thinking" in body||options.redirect!=="error")throw Error();
  const system=body.messages[0].content;
  const prompt=JSON.parse(body.messages[1].content);
  if(system.includes('"lines"')){
    let lines=[];
    if(prompt.kind==="social"){
      const town=prompt.cast.filter(m=>m.channels.includes("wailer"));
      const title=prompt.facts.project?.title??prompt.facts.title??"the launch";
      lines=[
        {speaker:town[0].id,text:"First town dispatch from "+title+".",afterMs:0,channel:"wailer"},
        {speaker:town[1].id,text:"Port Juniper reacts: <b>plain</b> launch notes.",afterMs:200,channel:"wailer"}
      ];
    } else if(prompt.kind==="chat"){
      await wait(700);
      const target=prompt.cast.find(m=>m.id===prompt.targetId);
      lines.push({speaker:target.id,text:"Reply from "+target.name+": keeping the brief on track.",afterMs:0,channel:"bubble"});
      const bystander=prompt.cast.find(m=>m.id!==target.id&&m.channels.includes("world"));
      if(bystander) lines.push({speaker:bystander.id,text:"Bystander "+bystander.name+" listening in.",afterMs:100,channel:"world"});
    } else {
      const first=prompt.cast[0];
      const second=prompt.cast.find(m=>m.id!==first.id&&m.channels.includes("world"));
      const title=prompt.facts.project?.title??prompt.facts.title??"project";
      lines.push({speaker:first.id,text:prompt.trigger+" dispatch for "+title+".",afterMs:0,channel:"bubble"});
      if(second) lines.push({speaker:second.id,text:"Noted on "+title+" from the studio floor.",afterMs:100,channel:"world"});
    }
    return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({lines})}}],usage:{total_tokens:44}});
  }
  const edits={
    "Make it cozy":["Good mornings start here","Warm bread and a warm welcome"],
    "Make it bold":["Warm bread and a warm welcome","Big flavor all day"],
    "Add a price filter":["Big flavor all day","Big flavor under seven"]
  };
  if(prompt.edit==="Invalid reply")return Response.json({});
  if(prompt.edit==="Keep it")edits[prompt.edit]=[prompt.current.headline,prompt.current.headline];
  if(prompt.edit && edits[prompt.edit]?.[0]!==prompt.current?.headline)throw Error("Missing context");
  return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({
    headline:edits[prompt.edit]?.[1]??"Good mornings start here",
    feature:prompt.edit==="Add a price filter"?"budget":"search",palette:"ocean"
  })}}],usage:{total_tokens:44}});
},endpoint);
server.listen(0,'127.0.0.1',()=>console.log(server.address().port));
""",
    ],
    stdout=subprocess.PIPE,
    text=True,
)

offline_server = subprocess.Popen(
    [
        "node",
        "--input-type=module",
        "-e",
        """
import {playServer} from './apps/gateway/src/play.ts';
const server = playServer("", async () => {throw Error("No model calls expected")});
server.listen(0,"127.0.0.1",()=>console.log(server.address().port));
""",
    ],
    stdout=subprocess.PIPE,
    text=True,
)

try:
    origin = "http://127.0.0.1:" + server.stdout.readline().strip()
    offline_origin = "http://127.0.0.1:" + offline_server.stdout.readline().strip()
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

        # Accepting a job sends one requirements beat and shows a provider bubble.
        card.get_by_role("button", name=re.compile("^Build Early Bird")).click()
        expect(
            page.get_by_test_id("world-chat-line")
            .filter(has_text="requirements dispatch for Early Bird")
        ).to_have_attribute("data-source", "provider")
        bubble = page.get_by_test_id("speech-bubble-stf_founder")
        expect(bubble).to_be_visible()
        expect(bubble).to_have_attribute("data-source", "provider")
        expect(bubble).to_contain_text("requirements dispatch for Early Bird")

        pause = card.get_by_role("button", name="Pause building", exact=True)
        if pause.count() and pause.is_visible():
            expect(pause).to_be_enabled()
            pause.click()

        # Player chat sends through the dock; Send is disabled while the reply is in flight.
        chat_target = page.get_by_test_id("chat-target")
        chat_target.select_option("stf_founder")
        chat_input = page.get_by_test_id("chat-input")
        chat_send = page.get_by_test_id("chat-send")
        chat_input.fill("How is the Early Bird brief looking?")
        expect(chat_send).to_be_enabled()
        chat_send.click()
        expect(chat_send).to_be_disabled()
        target_reply = (
            page.get_by_test_id("world-chat-line")
            .filter(has_text="Reply from")
        )
        expect(target_reply).to_be_visible()

        # Finish the build so the founder review transition fires its beat.
        next_day = page.get_by_role("group", name="Time controls").get_by_role(
            "button", name="Next day", exact=True
        )
        check_design = card.get_by_role("button", name=re.compile("^Check design A"))
        for _ in range(4):
            if check_design.count() and check_design.is_visible():
                break
            if next_day.count() and next_day.is_enabled():
                next_day.click()
            page.wait_for_timeout(450)
        expect(check_design).to_be_visible()
        expect(
            page.get_by_test_id("world-chat-line")
            .filter(has_text="review dispatch for Early Bird")
        ).to_have_attribute("data-source", "provider")

        # Check design and ship: delivery beat plus release social posts.
        check_design.click()
        ship = card.get_by_role("button", name=re.compile("^Ship Early Bird"))
        expect(ship).to_be_enabled()
        ship.click()
        expect(
            page.get_by_test_id("world-chat-line")
            .filter(has_text="delivery dispatch for Early Bird")
        ).to_have_attribute("data-source", "provider")
        expect(page.get_by_test_id("wailer-unread")).to_be_visible()

        # Wailer panel: tagline, newest-first provider posts, deterministic meta, no local footer.
        page.get_by_test_id("wailer-toggle").click()
        wailer = page.get_by_role("dialog", name="Wailer")
        expect(wailer).to_be_visible()
        assert page.evaluate(
            "document.querySelector('.wrap').inert === true"
        )
        wailer.focus()
        page.keyboard.press("Shift+Tab")
        assert page.evaluate(
            "document.activeElement.classList.contains('wailer-close')"
        )
        page.keyboard.press("Tab")
        assert page.evaluate(
            "document.activeElement.classList.contains('wailer-close')"
        )
        expect(wailer.locator(".wailer-tagline")).to_have_text(
            "What Port Juniper is wailing about."
        )
        posts = page.get_by_test_id("wailer-post")
        expect(posts).to_have_count(4)
        expect(posts.nth(0)).to_have_attribute("data-source", "provider")
        expect(posts.nth(1)).to_have_attribute("data-source", "provider")
        expect(posts.nth(0)).to_contain_text("Port Juniper reacts: <b>plain</b>")
        expect(posts.nth(1)).to_contain_text("First town dispatch from Early Bird.")
        expect(posts.nth(2)).to_have_attribute("data-source", "local")
        expect(posts.nth(3)).to_have_attribute("data-source", "local")
        expect(page.get_by_test_id("wailer-local-footer")).to_have_count(0)
        expect(page.locator(".wailer-post b")).to_have_count(0)
        assert "<b>plain</b>" in posts.nth(0).inner_text()
        first_post = posts.nth(0)
        avatar = first_post.locator(".wailer-avatar")
        expect(avatar).to_have_text("IG")
        avatar_style = avatar.get_attribute("style")
        assert avatar_style and "--avatar-hue:" in avatar_style
        metrics = [
            first_post.locator(".wailer-metrics > span").nth(i).get_attribute("aria-label")
            for i in range(3)
        ]
        assert re.fullmatch(r"\d+ replies", metrics[0]), metrics
        assert re.fullmatch(r"\d+ reposts", metrics[1]), metrics
        assert re.fullmatch(r"\d+ likes", metrics[2]), metrics
        toggle = page.get_by_test_id("wailer-toggle")
        page.keyboard.press("Escape")
        expect(wailer).to_have_count(0)
        expect(toggle).to_be_focused()
        assert page.evaluate(
            "document.querySelector('.wrap').inert === false"
        )
        toggle.click()
        expect(wailer).to_be_visible()
        reopened_first = page.get_by_test_id("wailer-post").nth(0)
        expect(reopened_first.locator(".wailer-avatar")).to_have_text("IG")
        assert reopened_first.locator(".wailer-avatar").get_attribute("style") == avatar_style
        reopened_metrics = [
            reopened_first.locator(".wailer-metrics > span").nth(i).get_attribute("aria-label")
            for i in range(3)
        ]
        assert reopened_metrics == metrics
        page.keyboard.press("Escape")
        expect(wailer).to_have_count(0)
        expect(toggle).to_be_focused()

        # City view: Wailer building pin, cross-view open, header toggle, no inspector.
        page.get_by_role("button", name="City", exact=True).click()
        city = page.get_by_role("region", name="City map")
        expect(city).to_be_visible()
        pin = city.get_by_role(
            "button", name="Wailer building — open feed", exact=True
        )
        expect(pin).to_be_visible()
        pin.click()
        expect(wailer).to_be_visible()
        expect(page.locator('aside[aria-label="Property details"]')).to_have_count(0)
        city_toggle = page.get_by_test_id("wailer-toggle-city")
        expect(city_toggle).to_have_attribute("aria-expanded", "true")
        page.keyboard.press("Escape")
        expect(wailer).to_have_count(0)
        expect(city_toggle).to_be_focused()
        expect(city_toggle).to_have_attribute("aria-label", "Open Wailer feed")
        city_toggle.click()
        expect(wailer).to_be_visible()
        expect(city_toggle).to_have_attribute("aria-expanded", "true")
        wailer.locator(".wailer-close").click()
        expect(wailer).to_have_count(0)
        expect(city_toggle).to_be_focused()
        page.get_by_role("button", name="Back to studio", exact=True).click()
        expect(city).to_have_count(0)

        # Phone: dock sheet, Wailer full-screen sheet, city pin, no overflow.
        page.set_viewport_size({"width": 360, "height": 800})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        dock = page.get_by_role("region", name="Studio chatter dock")
        expect(dock).to_be_visible()
        dock_toggle = dock.locator(".dock-toggle")
        if dock_toggle.get_attribute("aria-expanded") == "false":
            dock_toggle.click()
        sheet = dock.locator(".dock-panel")
        expect(sheet).to_be_visible()
        box = sheet.bounding_box()
        assert box and box["x"] >= -1 and box["x"] + box["width"] <= 361, box
        page.get_by_test_id("chat-input").fill("Phone dock check")
        expect(page.get_by_test_id("chat-input")).to_have_value("Phone dock check")
        dock.get_by_role("button", name="Close studio chatter").click()
        expect(sheet).to_have_count(0)
        dock_toggle.click()
        expect(dock.locator(".dock-panel")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        top_toggle = page.get_by_test_id("wailer-toggle")
        top_toggle.click()
        expect(wailer).to_be_visible()
        panel_box = wailer.bounding_box()
        assert panel_box and panel_box["width"] >= 359 and panel_box["height"] >= 799, panel_box
        page.keyboard.press("Escape")
        expect(wailer).to_have_count(0)
        expect(top_toggle).to_be_focused()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("button", name="City", exact=True).click()
        expect(city).to_be_visible()
        phone_pin = city.get_by_role(
            "button", name="Wailer building — open feed", exact=True
        )
        expect(phone_pin).to_be_visible()
        expect(phone_pin).to_contain_text("Wailer")
        phone_pin.click()
        expect(wailer).to_be_visible()
        page.keyboard.press("Escape")
        expect(wailer).to_have_count(0)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert "mock-private-key" not in page.content()

        # Offline page: no session meta, immediate local lines, no /api/dialogue, seeded Wailer.
        offline = browser.new_page(viewport={"width": 1280, "height": 900})
        offline.set_default_timeout(8000)
        offline.on("pageerror", lambda error: errors.append(str(error)))
        dialogue_requests = []
        offline.on(
            "request",
            lambda request: dialogue_requests.append(request.url)
            if "/api/dialogue" in request.url
            else None,
        )
        offline.goto(offline_origin)
        expect(offline.locator('meta[name="studio-session"]')).to_have_count(0)
        expect(offline.locator(".connected")).to_have_count(0)
        offline_card = offline.get_by_test_id("play-project")
        expect(offline_card).to_contain_text("Early Bird")
        offline_card.get_by_role("button", name=re.compile("^Build Early Bird")).click()
        local_line = (
            offline.get_by_test_id("world-chat-line")
            .filter(has_text="Early Bird brief is in")
        )
        expect(local_line).to_have_attribute("data-source", "local")
        expect(local_line.locator(".local-tag")).to_have_text("local")
        local_bubble = offline.get_by_test_id("speech-bubble-stf_founder")
        expect(local_bubble).to_be_visible()
        expect(local_bubble).to_have_attribute("data-source", "local")
        expect(local_bubble.locator(".local-tag")).to_have_text("local")
        offline.get_by_test_id("wailer-toggle").click()
        offline_wailer = offline.get_by_role("dialog", name="Wailer")
        expect(offline_wailer).to_be_visible()
        offline_posts = offline.get_by_test_id("wailer-post")
        expect(offline_posts).to_have_count(2)
        expect(offline_posts.nth(0)).to_have_attribute("data-source", "local")
        expect(offline_posts.nth(1)).to_have_attribute("data-source", "local")
        expect(offline_posts.nth(0)).to_contain_text("June Harbor")
        expect(offline_posts.nth(1)).to_contain_text("Theo Moss")
        expect(offline.get_by_test_id("wailer-local-footer")).to_have_text(
            "Showing local lines — no provider connected"
        )
        assert not dialogue_requests, dialogue_requests
        assert offline.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert "mock-private-key" not in offline.content()
        assert not errors, errors
        offline.close()
        page.close()
        browser.close()
finally:
    server.terminate()
    server.wait()
    offline_server.terminate()
    offline_server.wait()
print("Dialogue beats, chat, Wailer, city building, phone layout and offline fallback passed")
