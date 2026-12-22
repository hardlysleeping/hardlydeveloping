"""M1 vertical-slice smoke test. Run after `npm run build`.

Requires Python Playwright and Chromium. It plays the persistent cafe contract
through the stage popups, review, delivery, drawer ledger and portable ZIP
export, independent static serving and reload, on a 360 px phone viewport and
checks the desktop layout too.
"""
from pathlib import Path
import functools
import hashlib
import http.server
import json
import os
import re
import shutil
import tempfile
import threading
import zipfile

from playwright.sync_api import expect, sync_playwright


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    shutil.copytree("apps/game/dist", root / "dist")
    app_dir = root / "dist"
    app_server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0),
        functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(app_dir)),
    )
    threading.Thread(target=app_server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{app_server.server_port}"
    export_server = None
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"), headless=True
        )
        page = browser.new_page(viewport={"width": 360, "height": 800})
        page.set_default_timeout(6000)
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.goto(origin + "/")
        stage = page.locator('[data-renderer="stage"], [data-renderer="room"]')
        stage.wait_for()
        assert stage.count() == 1
        assert "1 on floor" in page.locator('[data-scene="staff"]').inner_text()
        assert page.locator('[data-scene="day"]').inner_text() == "Day 1 · Bedroom"
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        # Explicit new game starts the studio save with opening cash.
        page.get_by_role("button",name="Studio journal").click()
        page.get_by_role("button", name="New save").click()
        page.get_by_text("Started a new studio save").wait_for()
        assert "$2,500" in page.get_by_test_id("cash").inner_text()
        stage.wait_for()
        assert stage.count() == 1
        assert "1 on floor" in page.locator('[data-scene="staff"]').inner_text()
        assert page.locator('[data-scene="day"]').inner_text() == "Day 1 · Bedroom"

        monitor = page.get_by_test_id("stage-monitor")
        viewer = page.locator("dialog.viewer")
        monitor.focus()
        page.keyboard.press("Enter")
        expect(viewer).to_contain_text("Choose a commission")
        expect(viewer.locator("iframe")).to_have_count(0)
        page.keyboard.press("Escape")
        expect(monitor).to_be_focused()

        # The default screen is the stage; the phone anchor opens an accessible
        # dialog over it and Escape closes it, returning focus to the anchor.
        phone = page.get_by_test_id("stage-phone")
        phone.click()
        popup = page.get_by_test_id("stage-popup")
        popup.wait_for()
        assert popup.get_attribute("role") == "dialog"
        assert popup.get_attribute("aria-modal") == "true"
        assert phone.get_attribute("aria-expanded") == "true"
        popup.get_by_role("heading", name="First commissions").wait_for()
        assert popup.locator('article[data-brief="base.cafe"]').filter(
            has_text="Early Bird"
        ).count() == 1
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.keyboard.press("Escape")
        popup.wait_for(state="detached")
        assert (
            page.evaluate(
                "document.activeElement && document.activeElement.getAttribute('data-testid')"
            )
            == "stage-phone"
        )

        # Contract + brief: phone -> chunky offer card -> brief popup with real
        # scope, deadline, fee, optional choice and accept action.
        phone.click()
        popup = page.get_by_test_id("stage-popup")
        popup.wait_for()
        offer = popup.locator('article[data-brief="base.cafe"]')
        assert "2 target days" in offer.inner_text().lower()
        assert "$850" in offer.inner_text()
        offer.get_by_role("button", name="Open brief").click()
        popup.get_by_role("heading", name="Early Bird").wait_for()
        assert "Day 3 · 2 target days" in popup.inner_text()
        assert "Fee $850 · deposit $170 · balance $680" in popup.inner_text()
        assert "Visible opening hours" in popup.inner_text()
        assert popup.locator('fieldset.optional input[type="checkbox"]').count() == 1
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        # Accept the authored cafe brief, then make a real effort-allocation
        # choice with cost/risk preview (and switch back to Balanced).
        popup.get_by_role("button", name="Accept Early Bird").click()
        rush = popup.locator('[data-allocation="rush"]')
        rush.wait_for()
        cue = popup.get_by_test_id("action-feedback")
        expect(cue).to_contain_text("+$170")
        balanced = popup.locator('[data-allocation="balanced"]')
        craft = popup.locator('[data-allocation="craft"]')
        assert balanced.get_attribute("aria-pressed") == "true"
        assert "10 pts/day" in balanced.inner_text()
        assert "quality 90%" in balanced.inner_text()
        assert "deadline risk low" in balanced.inner_text()
        assert "20 pts/day" in rush.inner_text()
        assert "quality 80%" in rush.inner_text()
        assert "6 pts/day" in craft.inner_text()
        rush.click()
        popup.locator('[data-allocation="rush"][aria-pressed="true"]').wait_for()
        balanced = popup.locator('[data-allocation="balanced"]')
        balanced.click()
        popup.locator('[data-allocation="balanced"][aria-pressed="true"]').wait_for()

        # Pinboard popup drives the project from the stage.
        popup.get_by_role("button", name="Open pinboard").click()
        project = page.get_by_test_id("project")
        project.get_by_text("In development").wait_for()
        assert "$2,670" in page.get_by_test_id("cash").inner_text()
        assert project.get_by_text("Early Bird").count() >= 1
        assert project.get_by_text("Visible opening hours", exact=True).count() >= 1
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        # Work: two explicit day ticks complete 20 work points and reach review.
        work_time = popup.get_by_role("group", name="Work time controls")
        work_time.get_by_role("button", name="Next day").click()
        expect(project).to_contain_text("10 / 20 work points")
        expect(cue).to_contain_text("+10 work")
        expect(popup.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "50")
        assert cue.evaluate("el => el.getAnimations().length > 0 || getComputedStyle(el).animationName !== 'none'")
        page.keyboard.press("Escape")
        monitor.click()
        expect(viewer).to_contain_text("10 / 20 work points")
        draft = viewer.locator("iframe")
        expect(draft).to_have_attribute("sandbox", "allow-scripts allow-forms")
        expect(viewer.frame_locator("iframe").get_by_test_id("hours")).to_be_visible()
        product = viewer.frame_locator("iframe")
        # Wait for Chromium to route the pointer into the newly painted sandbox.
        draft_drinks = product.get_by_role("button", name="Drinks")
        draft.screenshot()
        draft_drinks.click()
        expect(product.get_by_test_id("menu").locator("li")).to_have_count(1)
        draft_doc = draft.get_attribute("srcdoc")
        viewer.get_by_role("button", name="Fullscreen").click()
        assert viewer.evaluate("el => el.offsetWidth === innerWidth && el.offsetHeight === innerHeight")
        page.keyboard.press("Escape")
        expect(viewer).to_be_visible()
        viewer.get_by_role("button", name="Close").click()
        expect(monitor).to_be_focused()
        page.get_by_test_id("stage-pinboard").click()
        work_time.get_by_role("button", name="Next day").click()
        project.get_by_text("In review").wait_for()
        expect(cue).to_contain_text("Ready for review")
        expect(popup.get_by_role("progressbar")).to_have_attribute("aria-valuenow", "100")
        assert page.get_by_test_id("cash").inner_text().strip() == "$2,670"

        # Starter + review: real files, passing checks and a sandboxed preview.
        project.get_by_role("button", name="Create starter & review").click()
        approve_button = project.get_by_role(
            "button", name=re.compile(r"^Approve ver_")
        )
        approve_button.wait_for()
        expect(cue).to_contain_text("3 / 3 checks passed")
        version_id = approve_button.inner_text().removeprefix("Approve ").strip()
        assert version_id.startswith("ver_") and version_id.endswith("base-cafe-1-1")
        checks = project.locator(".checks li")
        assert checks.count() == 3
        for index in range(checks.count()):
            assert checks.nth(index).locator(".badge").inner_text().upper() == "PASS"
        preview = page.get_by_test_id("preview")
        assert version_id in preview.inner_text()
        digest = page.get_by_test_id("version-digest").inner_text()
        assert len(digest) == 64
        iframe = preview.locator("iframe")
        assert iframe.get_attribute("srcdoc") == draft_doc
        sandbox = iframe.get_attribute("sandbox") or ""
        assert "allow-scripts" in sandbox
        assert "allow-same-origin" not in sandbox
        preview_frame = iframe.element_handle().content_frame()
        preview_frame.locator("[data-testid=hours]").wait_for()
        assert "open daily" in preview_frame.locator("[data-testid=hours]").inner_text().lower()
        # Exercise keyboard operation inside the scrolling pinboard as well.
        drinks = preview_frame.get_by_role("button", name="Drinks")
        drinks.press("Enter")
        expect(drinks).to_have_attribute("aria-pressed", "true")
        iframe.screenshot()
        preview_frame.get_by_role("button", name="All").click()
        expect(preview_frame.locator("[data-testid=menu] li")).to_have_count(3)
        drinks.click()
        expect(drinks).to_have_attribute("aria-pressed", "true")
        expect(preview_frame.locator("[data-testid=menu] li")).to_have_count(1)
        assert preview_frame.evaluate(
            "(()=>{try{return parent.document.body?'read':'read'}catch(e){return 'blocked'}})()"
        ) == "blocked"
        assert preview_frame.evaluate(
            "fetch('https://example.com').then(()=> 'allowed').catch(()=> 'blocked')"
        ) == "blocked"
        page.wait_for_timeout(150)
        assert not page_errors, page_errors

        # Approve the exact immutable candidate, deliver once and settle balance.
        project.get_by_role("button", name=f"Approve {version_id}").click()
        project.get_by_text(f"Approved {version_id}").wait_for()
        project.get_by_role("button", name="Deliver & settle $680").click()
        project.get_by_text("Delivered & settled").wait_for()
        expect(cue).to_contain_text("Delivered · +$680")
        expect(cue.locator("i")).to_have_count(5)
        page.emulate_media(reduced_motion="reduce")
        expect(cue.locator("i").first).to_be_hidden()
        expect(cue).to_have_css("animation-name", "none")
        page.emulate_media(reduced_motion="no-preference")
        assert page.get_by_test_id("cash").inner_text().strip() == "$3,350"
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        # Ledger and ZIP export now live behind the management drawer.
        page.keyboard.press("Escape")
        popup.wait_for(state="detached")
        page.get_by_role("button", name="Menu").click()
        drawer = page.locator("#management-drawer")
        drawer.wait_for()
        drawer.get_by_role("tab", name="Work").click()
        ledger = page.get_by_test_id("drawer-ledger")
        ledger.wait_for()
        assert ledger.locator("li").count() == 2
        assert ledger.filter(has_text=re.compile("settlement", re.I)).count() == 1
        assert ledger.filter(has_text="$680").count() == 1

        drawer.get_by_role("tab", name="Settings").click()
        with page.expect_download() as download_info:
            drawer.get_by_role("button", name="Download ZIP again").click()
        download = download_info.value
        assert download.suggested_filename == f"{version_id}.zip"
        zip_path = root / "export.zip"
        download.save_as(str(zip_path))
        target = root / "portable-site"
        target.mkdir()
        with zipfile.ZipFile(zip_path) as archive:
            names = set(archive.namelist())
            assert names == {"README.md", "app.js", "index.html", "manifest.json", "style.css"}
            archive.extractall(target)
        manifest = json.loads((target / "manifest.json").read_text())
        assert manifest["format"] == "hardlydeveloping-portable-static-v1"
        assert manifest["versionId"] == version_id
        assert manifest["digest"] == digest
        for item in manifest["files"]:
            data = (target / item["name"]).read_bytes()
            assert item["bytes"] == len(data)
            assert item["sha256"] == hashlib.sha256(data).hexdigest()
        assert "<script" in (target / "index.html").read_text()
        assert "HardlyDeveloping" not in (target / "index.html").read_text()
        assert manifest["provenance"]["recipeId"] == "base.cafe"
        assert manifest["provenance"]["source"] == "starter"
        page.keyboard.press("Escape")
        drawer.wait_for(state="detached")

        # The exported folder runs on its own static server, with no game runtime.
        export_server = http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0),
            functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(target)),
        )
        threading.Thread(target=export_server.serve_forever, daemon=True).start()
        export_origin = f"http://127.0.0.1:{export_server.server_port}"
        page.goto(export_origin + "/")
        page.get_by_role("heading", name="Early Bird").wait_for()
        hours = page.get_by_test_id("hours").inner_text().lower()
        assert "open daily" in hours and "7 am" in hours, repr(hours)
        page.get_by_role("button", name="Drinks").click()
        expect(page.locator("[data-testid=menu] li")).to_have_count(1)
        assert "Oat latte" in page.get_by_test_id("menu").inner_text()

        # Reload the studio from its own origin and verify persisted delivery.
        page.goto(origin + "/")
        page.get_by_test_id("cash").wait_for()
        assert page.get_by_test_id("cash").inner_text().strip() == "$3,350"
        page.get_by_test_id("stage-pinboard").click()
        popup = page.get_by_test_id("stage-popup")
        popup.wait_for()
        project = page.get_by_test_id("project")
        project.get_by_text("Delivered & settled").wait_for()
        expect(cue).to_have_count(0)
        project.get_by_text(version_id).first.wait_for()
        assert "Day 3" in page.locator(".hud").inner_text()
        page.keyboard.press("Escape")
        popup.wait_for(state="detached")
        assert not page_errors, page_errors

        monitor.click()
        expect(viewer).to_contain_text(f"Delivered · {version_id}")
        assert viewer.locator("iframe").get_attribute("srcdoc") == draft_doc
        assert viewer.evaluate("el => el.scrollWidth <= el.clientWidth")
        page.keyboard.press("Escape")

        expect(page.get_by_test_id("action-feedback")).to_have_count(0)
        # The room fills the board and the action bar stays on screen.
        page.set_viewport_size({"width": 1440, "height": 900})
        stage = page.locator(".stage-shell").bounding_box()
        desk = page.locator(".desk-card").bounding_box()
        assert stage["width"] > 1200 and stage["height"] > 450, stage
        assert desk["y"] + desk["height"] <= 901, desk
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        monitor.click()
        screen = viewer.locator("iframe")
        expect(screen).to_be_visible()
        assert screen.bounding_box()["width"] <= 375
        viewer.get_by_role("button", name="Desktop").click()
        assert screen.bounding_box()["width"] > 700
        viewer.get_by_role("button", name="Fullscreen").click()
        assert screen.bounding_box()["width"] > 1200
        viewer.get_by_role("button", name="Restore").click()
        page.keyboard.press("Escape")
        expect(monitor).to_be_focused()
        page.get_by_test_id("stage-phone").click()
        popup = page.get_by_test_id("stage-popup")
        popup.wait_for()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.keyboard.press("Escape")
        popup.wait_for(state="detached")
        page.set_viewport_size({"width": 360, "height": 800})
        columns = page.evaluate(
            "getComputedStyle(document.querySelector('.layout')).gridTemplateColumns"
        )
        assert len(columns.split()) == 1, columns
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        # Force the CSS room and check the same monitor on a narrow screen.
        page.add_init_script("""const original = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
              return kind.startsWith("webgl") ? null : original.call(this, kind, ...args);
            };""")
        page.reload()
        page.locator('[data-renderer="room"]').wait_for()
        monitor.click()
        expect(viewer).to_contain_text(f"Delivered · {version_id}")
        page.keyboard.press("Escape")
        expect(monitor).to_be_focused()
        assert not page_errors, page_errors
        browser.close()
    if export_server:
        export_server.shutdown()
    app_server.shutdown()
print("M1 browser journey, independent export and reload passed")
