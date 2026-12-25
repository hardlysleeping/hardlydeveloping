"""Phone-comfort tycoon journey at 360x800 and 390x844 with a mock provider and offline fallback."""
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
  return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({
    headline:"Good mornings start here",feature:"search",palette:"ocean"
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


def assert_no_overflow(page, label):
    overflow = page.evaluate("document.documentElement.scrollWidth - innerWidth")
    assert overflow <= 0, f"{label}: horizontal overflow {overflow}px"


def visible_boxes(locator):
    return locator.evaluate_all(
        """els => els.filter(el => {
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && style.visibility !== 'hidden';
        }).map(el => {
            const r = el.getBoundingClientRect();
            return {width: r.width, height: r.height, x: r.x, y: r.y};
        })"""
    )


def assert_targets(locator, minimum, label):
    boxes = visible_boxes(locator)
    assert boxes, f"{label}: no visible targets"
    small = [
        (round(box["width"], 1), round(box["height"], 1))
        for box in boxes
        if box["width"] + 0.5 < minimum or box["height"] + 0.5 < minimum
    ]
    assert not small, f"{label}: targets below {minimum}px: {small}"


def assert_fields(locator, font_size, minimum_height, label):
    boxes = visible_boxes(locator)
    assert boxes, f"{label}: no visible fields"
    for box in boxes:
        assert box["height"] + 0.5 >= minimum_height, f"{label}: field height {box}"
    sizes = locator.evaluate_all(
        """els => els.filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        }).map(el => parseFloat(getComputedStyle(el).fontSize))"""
    )
    small = [size for size in sizes if size + 0.1 < font_size]
    assert not small, f"{label}: font sizes below {font_size}px: {small}"


def overlaps(a, b):
    return not (
        a["x"] + a["width"] <= b["x"]
        or b["x"] + b["width"] <= a["x"]
        or a["y"] + a["height"] <= b["y"]
        or b["y"] + b["height"] <= a["y"]
    )


def assert_sheet_fits(page, locator, label, bottom_tolerance=14):
    box = locator.bounding_box()
    assert box, f"{label}: no bounding box"
    viewport = page.evaluate("({width: innerWidth, height: innerHeight})")
    assert box["x"] >= -1 and box["x"] + box["width"] <= viewport["width"] + 1, (
        f"{label}: horizontal box {box} outside {viewport}"
    )
    assert box["y"] >= -1 and box["y"] + box["height"] <= viewport["height"] + 1, (
        f"{label}: vertical box {box} outside {viewport}"
    )
    bottom = box["y"] + box["height"]
    assert abs(bottom - viewport["height"]) <= bottom_tolerance, (
        f"{label}: sheet bottom {bottom} not anchored to viewport {viewport}"
    )


def assert_scrolls(locator, label):
    styles = locator.evaluate(
        """el => {
            const style = getComputedStyle(el);
            return {
                overflowY: style.overflowY,
                scrollWidth: el.scrollWidth,
                clientWidth: el.clientWidth
            };
        }"""
    )
    assert styles["overflowY"] in ("auto", "scroll"), f"{label}: not scrollable {styles}"
    assert styles["scrollWidth"] <= styles["clientWidth"] + 1, (
        f"{label}: horizontal overflow {styles}"
    )


try:
    origin = "http://127.0.0.1:" + server.stdout.readline().strip()
    offline_origin = "http://127.0.0.1:" + offline_server.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))

        for width, height in [(360, 800), (390, 844)]:
            page = browser.new_page(viewport={"width": width, "height": height})
            page.set_default_timeout(8000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(origin)
            assert_no_overflow(page, f"{width}: initial")
            assert "mock-private-key" not in page.content()
            assert_targets(page.locator(".top-actions button"), 44, "top actions")

            # Chatter starts collapsed on phones, without aria-controls.
            dock = page.get_by_role("region", name="Studio chatter dock")
            dock_toggle = dock.locator(".dock-toggle")
            expect(dock_toggle).to_have_attribute("aria-expanded", "false")
            assert dock_toggle.get_attribute("aria-controls") is None
            assert_targets(dock_toggle, 44, "dock toggle")

            # Journal sheet -> explicit new save starts at opening cash.
            page.get_by_role("button", name="Studio journal").click()
            journal = page.get_by_role("dialog", name="Studio journal")
            expect(journal).to_be_visible()
            assert_sheet_fits(page, journal, "journal")
            assert_scrolls(journal, "journal")
            assert_targets(journal.locator(".popup-head button"), 44, "journal close")
            journal.get_by_role("button", name="New save").click()
            expect(page.get_by_text("Started a new studio save")).to_be_visible()
            assert "$2,500" in page.get_by_test_id("cash").inner_text()
            assert_no_overflow(page, f"{width}: new save")

            # Offer card: pace choices, 48px primary action, build and pause.
            card = page.get_by_test_id("play-project")
            expect(card).to_contain_text("Early Bird")
            assert_targets(card.locator(".pace-picks button"), 44, "pace picks")
            card.get_by_role("button", name=re.compile("^Rush")).click()
            expect(card.get_by_role("button", name=re.compile("^Rush"))).to_have_attribute(
                "aria-pressed", "true"
            )
            card.get_by_role("button", name=re.compile("^Balanced")).click()
            expect(
                card.get_by_role("button", name=re.compile("^Balanced"))
            ).to_have_attribute("aria-pressed", "true")
            build = card.get_by_role("button", name=re.compile("^Build Early Bird"))
            assert_targets(build, 48, "build go")
            build.click()
            pause = card.get_by_role("button", name="Pause building", exact=True)
            expect(pause).to_be_visible()
            assert_targets(pause, 48, "pause go")
            pause.click()
            expect(card).to_contain_text("Resume building")

            # Stage anchors and time controls are 44px targets; stage fits 220-300px.
            stage_height = page.locator(
                '[data-renderer="stage"], [data-renderer="room"]'
            ).first.bounding_box()["height"]
            assert 220 <= stage_height <= 300, f"stage height {stage_height}"
            assert_targets(
                page.get_by_role("group", name="Studio anchors").locator("button"),
                44,
                "stage anchors",
            )
            time_controls = page.get_by_role("group", name="Time controls")
            expect(time_controls).to_be_visible()
            assert_targets(time_controls.locator("button"), 44, "time controls")

            # Bug catch and mid-build decision remain reachable on the phone.
            bug = page.get_by_role("button", name="Catch bug for a quality boost")
            if bug.count() and bug.is_visible():
                bug.click()
                expect(card).to_contain_text("bugs caught")
            decision = card.get_by_test_id("midbuild-decision")
            if decision.count() and decision.is_visible():
                option = decision.locator(".midbuild-option").first
                assert_targets(option, 44, "midbuild option")
                option.click()
                expect(card.get_by_test_id("midbuild-chosen")).to_be_visible()

            # Stage pinboard opens as a bottom sheet; Escape returns focus.
            pinboard = page.get_by_test_id("stage-pinboard")
            assert_targets(pinboard, 44, "stage pinboard")
            pinboard.click()
            popup = page.get_by_test_id("stage-popup")
            expect(popup).to_be_visible()
            assert_sheet_fits(page, popup, "stage popup")
            assert_scrolls(popup, "stage popup")
            assert_targets(popup.locator(".popup-head button"), 44, "stage popup close")
            page.keyboard.press("Escape")
            expect(popup).to_have_count(0)
            expect(pinboard).to_be_focused()

            # Advance day ticks to review, then ship and settle.
            check_design = card.get_by_role("button", name=re.compile("^Check design A"))
            next_day = time_controls.get_by_role("button", name="Next day", exact=True)
            for _ in range(8):
                if check_design.count() and check_design.is_visible():
                    break
                next_day.click()
                page.wait_for_timeout(350)
            expect(check_design).to_be_visible()
            check_design.click()
            ship = card.get_by_role("button", name=re.compile("^Ship Early Bird"))
            expect(ship).to_be_enabled()
            assert_targets(ship, 48, "ship go")
            ship.click()
            expect(card).to_contain_text("Early Bird shipped")
            assert_no_overflow(page, f"{width}: shipped")

            # Product monitor sheet: contained bottom sheet, fullscreen toggle intact.
            monitor = page.get_by_test_id("stage-monitor")
            monitor.click()
            viewer = page.locator("dialog.viewer")
            expect(viewer).to_be_visible()
            assert_sheet_fits(page, viewer, "viewer")
            assert_scrolls(viewer, "viewer")
            assert_targets(viewer.locator(".popup-head button"), 44, "viewer close")
            viewer.get_by_role("button", name="Fullscreen").click()
            assert viewer.evaluate(
                "el => el.offsetWidth === innerWidth && el.offsetHeight === innerHeight"
            )
            viewer.get_by_role("button", name="Restore").click()
            page.keyboard.press("Escape")
            expect(viewer).not_to_be_visible()
            expect(monitor).to_be_focused()

            # Research lab sheet, with a real upgrade action and focus return.
            research = card.get_by_role("button", name=re.compile("RP · Research"))
            expect(research).to_be_visible()
            research.click()
            lab = page.get_by_role("dialog", name="Studio research")
            expect(lab).to_be_visible()
            expect(lab).to_contain_text("1 RP")
            assert_sheet_fits(page, lab, "lab")
            assert_scrolls(lab, "lab")
            assert_targets(lab.locator(".popup-head button"), 44, "lab close")
            upgrade = lab.get_by_role("button", name="Workshop upgrade for 1 RP")
            assert_targets(upgrade, 44, "research upgrade")
            upgrade.click()
            expect(lab).to_contain_text("Workshop · Lv 1")
            page.keyboard.press("Escape")
            expect(lab).not_to_be_visible()
            expect(research).to_be_focused()
            assert_no_overflow(page, f"{width}: research")

            # Journal and portfolio archive sheets keep the same contained layout.
            journal_button = page.get_by_role("button", name="Studio journal")
            journal_button.click()
            expect(journal).to_be_visible()
            journal.get_by_role("button", name=re.compile("Portfolio")).click()
            archive = page.get_by_role("dialog", name="Portfolio")
            expect(archive).to_be_visible()
            assert_sheet_fits(page, archive, "archive")
            assert_scrolls(archive, "archive")
            assert_targets(archive.locator(".popup-head button"), 44, "archive close")
            expect(archive).to_contain_text("Early Bird")
            archive.locator(".popup-head button").click()
            expect(archive).not_to_be_visible()

            # Chatter dock sheet: focus on open, provider lines and reply,
            # Escape closes and returns focus; close button does the same.
            dock_toggle.click()
            expect(dock_toggle).to_have_attribute("aria-expanded", "true")
            expect(dock_toggle).to_have_attribute(
                "aria-controls", "studio-chatter-panel"
            )
            sheet = dock.locator(".dock-panel")
            expect(sheet).to_be_visible()
            expect(dock.locator(".sheet-close")).to_be_focused()
            assert_sheet_fits(page, sheet, "chatter sheet")
            assert_targets(dock.locator(".sheet-close"), 44, "chatter close")
            assert_fields(
                dock.locator(".composer select, .composer input"), 16, 44, "chatter fields"
            )
            assert_targets(dock.get_by_test_id("chat-target"), 44, "chat select")
            assert_targets(dock.get_by_test_id("chat-send"), 44, "chat send")
            assert_scrolls(dock.locator(".log"), "chatter log")
            expect(
                dock.get_by_test_id("world-chat-line").filter(
                    has_text="requirements dispatch for Early Bird"
                )
            ).to_have_attribute("data-source", "provider")
            chat_target = dock.get_by_test_id("chat-target")
            chat_target.select_option("stf_founder")
            chat_input = dock.get_by_test_id("chat-input")
            chat_input.fill("Phone chat: how is the Early Bird brief looking?")
            chat_send = dock.get_by_test_id("chat-send")
            chat_send.click()
            expect(chat_send).to_be_disabled()
            expect(
                dock.get_by_test_id("world-chat-line").filter(
                    has_text="Reply from"
                )
            ).to_be_visible()
            assert_no_overflow(page, f"{width}: chatter")
            page.keyboard.press("Escape")
            expect(sheet).to_have_count(0)
            expect(dock_toggle).to_be_focused()
            expect(dock_toggle).to_have_attribute("aria-expanded", "false")
            assert dock_toggle.get_attribute("aria-controls") is None
            dock_toggle.click()
            expect(sheet).to_be_visible()
            expect(dock.locator(".sheet-close")).to_be_focused()
            dock.get_by_role("button", name="Close studio chatter").click()
            expect(sheet).to_have_count(0)
            expect(dock_toggle).to_be_focused()

            # Wailer full-screen sheet, provider posts, focus trap, inert wrap.
            wailer_toggle = page.get_by_test_id("wailer-toggle")
            assert_targets(wailer_toggle, 44, "wailer toggle")
            expect(page.get_by_test_id("wailer-unread")).to_be_visible()
            wailer_toggle.click()
            wailer = page.get_by_role("dialog", name="Wailer")
            expect(wailer).to_be_visible()
            assert page.evaluate("document.querySelector('.wrap').inert === true")
            expect(wailer).to_have_css("transform", "none")
            box = wailer.bounding_box()
            assert (
                box
                and box["x"] <= 1
                and box["y"] <= 1
                and box["width"] >= width - 1
                and box["height"] >= height - 1
            ), box
            assert_targets(wailer.locator(".wailer-close"), 44, "wailer close")
            expect(wailer.locator(".wailer-tagline")).to_have_text(
                "What Port Juniper is wailing about."
            )
            assert_scrolls(wailer.locator(".wailer-feed"), "wailer feed")
            expect(
                wailer.locator('[data-testid="wailer-post"][data-source="provider"]').first
            ).to_be_visible()
            expect(
                wailer.locator('[data-testid="wailer-post"][data-source="local"]').first
            ).to_be_visible()
            page.keyboard.press("Escape")
            expect(wailer).to_have_count(0)
            expect(wailer_toggle).to_be_focused()
            assert page.evaluate("document.querySelector('.wrap').inert === false")
            assert_no_overflow(page, f"{width}: wailer")

            # City: header/footer targets, Wailer pin, inspector bottom sheet.
            page.get_by_role("button", name="City", exact=True).click()
            city = page.get_by_role("region", name="City map")
            expect(city).to_be_visible()
            assert_no_overflow(page, f"{width}: city")
            assert_targets(page.locator(".top-actions button"), 44, "city top actions")
            city_header = city.locator("header").bounding_box()
            city_hud = page.locator(".hud").bounding_box()
            city_actions = page.locator(".top-actions").bounding_box()
            assert city_header and city_hud and city_actions
            assert not overlaps(city_header, city_hud), (city_header, city_hud)
            assert not overlaps(city_header, city_actions), (city_header, city_actions)
            assert city_header["y"] + city_header["height"] <= height, city_header
            footer_button = city.locator("footer button")
            expect(footer_button).to_be_visible()
            assert_targets(footer_button, 48, "city footer")
            assert city.locator('aside[aria-label="Property details"]').count() == 0
            city_toggle = page.get_by_test_id("wailer-toggle-city")
            assert_targets(city_toggle, 44, "city wailer toggle")
            pin = city.get_by_role("button", name="Wailer building — open feed", exact=True)
            expect(pin).to_be_visible()
            assert_targets(pin, 44, "city wailer pin")
            expect(pin).to_contain_text("Wailer")
            pin.click()
            expect(wailer).to_be_visible()
            assert city.locator('aside[aria-label="Property details"]').count() == 0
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

            lot = city.get_by_role("button", name="Lot 01", exact=True)
            lot.click()
            inspector = city.locator('aside[aria-label="Property details"]')
            expect(inspector).to_be_visible()
            expect(inspector).to_contain_text("Design an office")
            assert city.locator("footer").count() == 0
            inspector_box = inspector.bounding_box()
            assert inspector_box["y"] >= height * 0.25, inspector_box
            assert_sheet_fits(page, inspector, "city inspector")
            assert_scrolls(inspector, "city inspector")
            assert_targets(inspector.locator(".close"), 44, "inspector close")
            assert_fields(
                inspector.locator("input, select"),
                16,
                44,
                "city inspector fields",
            )
            city_box = city.bounding_box()
            assert (
                city_box
                and city_box["y"] >= -1
                and city_box["y"] + city_box["height"] <= height + 1
            ), city_box
            assert_no_overflow(page, f"{width}: city inspector")
            inspector.get_by_role("button", name="Close property").click()
            expect(inspector).to_have_count(0)
            expect(footer_button).to_be_visible()
            footer_button.click()
            page.wait_for_timeout(250)
            assert_no_overflow(page, f"{width}: city next week")

            page.get_by_role("button", name="Back to studio", exact=True).click()
            expect(city).to_have_count(0)
            assert_no_overflow(page, f"{width}: back to studio")

            # Management drawer phone sheet: tabs, ledger, settings, Escape focus.
            menu = page.get_by_role("button", name="Menu", exact=True)
            assert_targets(page.locator(".top-actions button"), 44, "studio top actions")
            menu.click()
            drawer = page.locator("#management-drawer")
            expect(drawer).to_be_visible()
            assert_sheet_fits(page, drawer, "management drawer")
            assert_scrolls(drawer, "management drawer")
            assert_targets(drawer.locator(".drawer-head button"), 44, "drawer close")
            tabs = drawer.get_by_role("tab")
            assert tabs.count() >= 4
            assert_targets(tabs, 44, "drawer tabs")
            tabs_box = drawer.locator(".drawer-tabs").bounding_box()
            assert tabs_box and tabs_box["height"] >= 44, tabs_box
            drawer.get_by_role("tab", name="Work").click()
            ledger = drawer.get_by_test_id("drawer-ledger")
            expect(ledger).to_be_visible()
            assert ledger.locator("li").count() >= 2
            assert_no_overflow(page, f"{width}: drawer work")
            drawer.get_by_role("tab", name="Settings").click()
            expect(drawer).to_contain_text("Display")
            assert_targets(drawer.locator("button.chip"), 44, "drawer settings chips")
            page.keyboard.press("Escape")
            expect(drawer).to_have_count(0)
            expect(menu).to_be_focused()
            assert_no_overflow(page, f"{width}: drawer closed")

            assert "mock-private-key" not in page.content()
            assert not errors, errors
            page.close()

        # Offline phone: local lines, seeded Wailer posts, no dialogue requests.
        offline = browser.new_page(viewport={"width": 360, "height": 800})
        offline.set_default_timeout(8000)
        offline_errors = []
        offline.on("pageerror", lambda error: offline_errors.append(str(error)))
        dialogue_requests = []
        offline.on(
            "request",
            lambda request: dialogue_requests.append(request.url)
            if "/api/dialogue" in request.url
            else None,
        )
        offline.goto(offline_origin)
        assert_no_overflow(offline, "offline initial")
        expect(offline.locator('meta[name="studio-session"]')).to_have_count(0)
        expect(offline.locator(".connected")).to_have_count(0)
        offline_card = offline.get_by_test_id("play-project")
        expect(offline_card).to_contain_text("Early Bird")
        offline_build = offline_card.get_by_role("button", name=re.compile("^Build Early Bird"))
        assert_targets(offline_build, 48, "offline build")
        offline_build.click()
        offline_dock = offline.get_by_role("region", name="Studio chatter dock")
        offline_toggle = offline_dock.locator(".dock-toggle")
        assert_targets(offline_toggle, 44, "offline dock toggle")
        offline_toggle.click()
        expect(offline_dock.locator(".dock-panel")).to_be_visible()
        local_line = offline.get_by_test_id("world-chat-line").filter(
            has_text="Early Bird brief is in"
        )
        expect(local_line).to_have_attribute("data-source", "local")
        expect(local_line.locator(".local-tag")).to_have_text("local")
        local_bubble = offline.get_by_test_id("speech-bubble-stf_founder")
        expect(local_bubble).to_be_visible()
        expect(local_bubble).to_have_attribute("data-source", "local")
        assert_no_overflow(offline, "offline dock")
        offline.keyboard.press("Escape")
        expect(offline_dock.locator(".dock-panel")).to_have_count(0)
        expect(offline_toggle).to_be_focused()
        offline.get_by_test_id("wailer-toggle").click()
        offline_wailer = offline.get_by_role("dialog", name="Wailer")
        expect(offline_wailer).to_be_visible()
        assert_targets(offline_wailer.locator(".wailer-close"), 44, "offline wailer close")
        offline_posts = offline.get_by_test_id("wailer-post")
        expect(offline_posts).to_have_count(2)
        expect(offline_posts.nth(0)).to_have_attribute("data-source", "local")
        expect(offline_posts.nth(1)).to_have_attribute("data-source", "local")
        expect(offline_posts.nth(0)).to_contain_text("June Harbor")
        expect(offline_posts.nth(1)).to_contain_text("Theo Moss")
        expect(offline.get_by_test_id("wailer-local-footer")).to_have_text(
            "Showing local lines — no provider connected"
        )
        offline_wailer.locator(".wailer-close").click()
        expect(offline_wailer).to_have_count(0)
        assert_no_overflow(offline, "offline wailer")
        assert not dialogue_requests, dialogue_requests
        assert "mock-private-key" not in offline.content()
        assert not offline_errors, offline_errors
        offline.close()
        browser.close()
finally:
    server.terminate()
    server.wait()
    offline_server.terminate()
    offline_server.wait()
print("Phone tycoon loop, sheets, city, management, Wailer and offline fallback passed")
