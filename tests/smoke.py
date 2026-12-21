"""M1 vertical-slice smoke test. Run after `npm run build`.

Requires Python Playwright and Chromium. It plays the persistent cafe contract
through review, delivery, portable ZIP export, independent static serving and
reload, on a phone viewport and checks the desktop layout too.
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

from playwright.sync_api import sync_playwright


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
        page = browser.new_page(viewport={"width": 375, "height": 812})
        page.set_default_timeout(6000)
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.goto(origin + "/")
        page.get_by_text("First commissions").wait_for()
        page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        # Explicit new game starts the studio save with opening cash.
        page.get_by_role("button", name="New save").click()
        page.get_by_text("Started a new studio save").wait_for()
        assert "$2,500" in page.get_by_test_id("cash").inner_text()
        stage = page.locator('[data-renderer="stage"], [data-renderer="room"]')
        stage.wait_for()
        assert stage.count() == 1
        assert "1 on floor" in page.locator('[data-scene="staff"]').inner_text()
        assert page.locator('[data-scene="day"]').inner_text() == "Day 1 · Bedroom"

        # Contract + brief: accept the authored cafe brief.
        offer = page.locator("article.offer").filter(has_text="Early Bird")
        offer.get_by_role("button", name="Accept Early Bird").click()
        project = page.get_by_test_id("project")
        project.get_by_text("In development").wait_for()
        assert "$2,670" in page.get_by_test_id("cash").inner_text()
        assert project.get_by_text("Early Bird").count() >= 1
        assert project.get_by_text("Visible opening hours", exact=True).count() >= 1
        page.evaluate("document.documentElement.scrollWidth<=innerWidth")

        # Work: two explicit day ticks complete 20 work points and reach review.
        for _ in range(2):
            page.get_by_role("button", name="Next day").click()
        project.get_by_text("In review").wait_for()
        assert page.get_by_test_id("cash").inner_text().strip() == "$2,670"

        # Starter + review: real files, passing checks and a sandboxed preview.
        page.get_by_role("button", name="Create starter & review").click()
        approve_button = project.get_by_role(
            "button", name=re.compile(r"^Approve ver_")
        )
        approve_button.wait_for()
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
        sandbox = iframe.get_attribute("sandbox") or ""
        assert "allow-scripts" in sandbox
        assert "allow-same-origin" not in sandbox
        preview_frame = iframe.element_handle().content_frame()
        preview_frame.locator("[data-testid=hours]").wait_for()
        assert "open daily" in preview_frame.locator("[data-testid=hours]").inner_text().lower()
        preview_frame.get_by_role("button", name="Drinks").click()
        assert preview_frame.locator("[data-testid=menu] li").count() == 1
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
        assert page.get_by_test_id("cash").inner_text().strip() == "$3,350"
        ledger = page.locator(".ledger li")
        assert ledger.count() == 2
        assert ledger.filter(has_text="settlement").count() == 1
        assert ledger.filter(has_text="$680").count() == 1

        # Export the pinned version as a portable static ZIP.
        with page.expect_download() as download_info:
            project.get_by_role("button", name="Download ZIP again").click()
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
        assert page.locator("[data-testid=menu] li").count() == 1
        assert "Oat latte" in page.get_by_test_id("menu").inner_text()

        # Reload the studio from its own origin and verify persisted delivery.
        page.goto(origin + "/")
        page.get_by_test_id("cash").wait_for()
        assert page.get_by_test_id("cash").inner_text().strip() == "$3,350"
        project = page.get_by_test_id("project")
        project.get_by_text("Delivered & settled").wait_for()
        project.get_by_text(version_id).first.wait_for()
        assert "Day 3" in page.locator(".hud").inner_text()
        assert not page_errors, page_errors

        # Desktop keeps work and results alongside; phone stays overflow-free.
        page.set_viewport_size({"width": 1440, "height": 900})
        columns = page.evaluate(
            "getComputedStyle(document.querySelector('.layout')).gridTemplateColumns"
        )
        assert len(columns.split()) == 2, columns
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.set_viewport_size({"width": 375, "height": 812})
        columns = page.evaluate(
            "getComputedStyle(document.querySelector('.layout')).gridTemplateColumns"
        )
        assert len(columns.split()) == 1, columns
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        browser.close()
    if export_server:
        export_server.shutdown()
    app_server.shutdown()
print("M1 browser journey, independent export and reload passed")
