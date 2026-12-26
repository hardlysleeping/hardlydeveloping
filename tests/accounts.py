"""End-to-end accounts, sync, profiles, import/export and PWA journey.

Desktop 1280x900 and phone 390x844 against a temporary hosted cloud server:
account signup, upload/sync, cross-device sign-in, offline PWA boot and local
play, revision-conflict copy, .hdsave/.hdprofile export/import, local profile
management, sign-out/sign-in and account deletion.  All storage is temporary
and no dialogue/API provider calls are allowed.
"""
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROMIUM = os.getenv("CHROMIUM_PATH")
EMAIL = "player@example.com"
PASSWORD = "correct-horse-battery"

assert CHROMIUM, "Set CHROMIUM_PATH to the Chromium executable"

tempdir = tempfile.mkdtemp(prefix="hd-accounts-")
server = subprocess.Popen(
    [
        "node",
        "--input-type=module",
        "-e",
        """
import { createCloudServer } from './apps/cloud/src/server.ts';
const cloud = createCloudServer({
  dataDir: process.env.DATA_DIR,
  secureCookies: false,
});
const shutdown = async () => {
  try { await cloud.close(); } catch {}
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
cloud.server.listen(0, '127.0.0.1', () => {
  console.log(cloud.server.address().port);
});
""",
    ],
    cwd=str(ROOT),
    env={**os.environ, "DATA_DIR": tempdir},
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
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
        assert box["height"] + 0.5 >= minimum_height, (
            f"{label}: field height {box}"
        )
    sizes = locator.evaluate_all(
        """els => els.filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        }).map(el => parseFloat(getComputedStyle(el).fontSize))"""
    )
    small = [size for size in sizes if size + 0.1 < font_size]
    assert not small, f"{label}: font sizes below {font_size}px: {small}"


def assert_button_heights(locator, minimum, label):
    boxes = visible_boxes(locator)
    assert boxes, f"{label}: no visible targets"
    small = [
        round(box["height"], 1)
        for box in boxes
        if box["height"] + 0.5 < minimum
    ]
    assert not small, f"{label}: button heights below {minimum}px: {small}"


class Dialogs:
    """Auto-accepts prompts/confirms and records every native dialog."""

    def __init__(self, label):
        self.label = label
        self.prompts = []
        self.confirm_accept = True
        self.log = []

    def attach(self, page):
        page.on("dialog", self._handle)

    def _handle(self, dialog):
        entry = {"type": dialog.type, "message": dialog.message}
        if dialog.type == "prompt":
            value = (
                self.prompts.pop(0)
                if self.prompts
                else (dialog.default_value or "")
            )
            entry["value"] = value
            self.log.append(entry)
            dialog.accept(value)
        elif dialog.type == "confirm":
            entry["accepted"] = self.confirm_accept
            self.log.append(entry)
            if self.confirm_accept:
                dialog.accept()
            else:
                dialog.dismiss()
        else:
            self.log.append(entry)
            dialog.accept()

    def clear(self):
        self.log.clear()

    def last(self):
        assert self.log, f"{self.label}: no dialog was shown"
        return self.log[-1]

    def confirm_count(self):
        return sum(1 for entry in self.log if entry["type"] == "confirm")


def open_data(page):
    drawer = page.locator("#management-drawer")
    if not drawer.is_visible():
        page.get_by_role("button", name="Menu", exact=True).click()
        expect(drawer).to_be_visible()
    drawer.get_by_role("tab", name="Data").click()
    expect(drawer.locator(".data-panel")).to_be_visible()
    return drawer


def close_drawer(page):
    drawer = page.locator("#management-drawer")
    if drawer.count():
        page.keyboard.press("Escape")
        expect(drawer).to_have_count(0)


def profile_card(page, name, kind):
    return (
        page.locator("article.mini-card")
        .filter(
            has=page.locator(
                ".mini-head strong", has_text=re.compile(f"^{re.escape(name)}$")
            )
        )
        .filter(
            has=page.locator(".pill", has_text=re.compile(f"^{re.escape(kind)}$"))
        )
    )


def save_row(page, name):
    return page.locator('ul[aria-label="Saves"] li').filter(
        has=page.locator(
            ".mini-head strong", has_text=re.compile(f"^{re.escape(name)}$")
        )
    )


def day_text(page):
    return page.evaluate(
        """() => Array.from(document.querySelectorAll('.hud .stat span'))
            .map(el => el.textContent.trim())
            .find(text => text.startsWith('Day ')) || ''"""
    )


def cash_text(page):
    return page.get_by_test_id("cash").inner_text()


def next_day_number(text):
    match = re.search(r"Day (\d+)", text)
    assert match, f"unreadable day text: {text!r}"
    return int(match.group(1))


def wait_controller(page):
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")
    try:
        page.wait_for_function(
            "navigator.serviceWorker.controller !== null", timeout=10000
        )
    except Exception:
        page.reload()
        page.wait_for_function(
            "navigator.serviceWorker.controller !== null", timeout=10000
        )


def check_phone_data_layout(page, drawer, label):
    assert_no_overflow(page, label)
    assert_targets(
        drawer.locator(".data-panel button"), 44, f"{label}: buttons"
    )
    assert_fields(
        drawer.locator(".data-panel .field input"),
        16,
        44,
        f"{label}: fields",
    )


def check_desktop_data_layout(page, drawer, label):
    assert_no_overflow(page, label)
    drawer_box = drawer.bounding_box()
    viewport = page.evaluate("({width: innerWidth, height: innerHeight})")
    assert drawer_box, f"{label}: drawer has no box"
    assert drawer_box["x"] >= -1 and drawer_box["x"] + drawer_box["width"] <= viewport["width"] + 1, (
        f"{label}: drawer outside viewport {drawer_box} {viewport}"
    )
    assert_button_heights(
        drawer.locator(".data-panel button"), 38, f"{label}: buttons"
    )
    assert_fields(
        drawer.locator(".data-panel .field input"),
        16,
        38,
        f"{label}: fields",
    )


requests = []
console_errors_a = []
# The boot-time account probe (`me()` before sign-in) answers 401, which
# Chromium logs as a resource error even though the app handles it as null.
EXPECTED_AUTH_PROBE = "Failed to load resource: the server responded with a status of 401 (Unauthorized)"


def record_desktop_console(msg):
    if msg.type != "error":
        return
    if msg.text == EXPECTED_AUTH_PROBE:
        return
    console_errors_a.append(msg.text)


page_errors_a = []
page_errors_b = []
try:
    origin = "http://127.0.0.1:" + server.stdout.readline().strip()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM)
        context_a = browser.new_context(viewport={"width": 1280, "height": 900})
        context_b = browser.new_context(viewport={"width": 390, "height": 844})
        page_a = context_a.new_page()
        page_b = context_b.new_page()
        page_a.set_default_timeout(15000)
        page_b.set_default_timeout(15000)

        dialogs_a = Dialogs("desktop")
        dialogs_b = Dialogs("phone")
        dialogs_a.attach(page_a)
        dialogs_b.attach(page_b)

        page_a.on("request", lambda req: requests.append(("desktop", req.method, req.url)))
        page_b.on("request", lambda req: requests.append(("phone", req.method, req.url)))
        page_a.on("console", record_desktop_console)
        page_a.on("pageerror", lambda err: page_errors_a.append(str(err)))
        page_b.on("pageerror", lambda err: page_errors_b.append(str(err)))

        # Step 1: desktop boots the built PWA shell with manifest and worker.
        page_a.goto(origin)
        expect(page_a.get_by_test_id("play-project")).to_be_visible()
        manifest = page_a.locator('link[rel="manifest"]')
        expect(manifest).to_have_count(1)
        assert "manifest.webmanifest" in (manifest.get_attribute("href") or "")
        sw_script = page_a.evaluate(
            "navigator.serviceWorker.ready.then(reg => reg.active ? reg.active.scriptURL : null)"
        )
        assert sw_script and sw_script.endswith("/sw.js"), f"bad worker {sw_script}"
        assert not page_errors_a, f"desktop page errors at boot: {page_errors_a}"
        assert not console_errors_a, f"desktop console errors at boot: {console_errors_a}"
        drawer_a = open_data(page_a)
        expect(drawer_a.get_by_role("tab", name="Data")).to_be_visible()
        check_desktop_data_layout(page_a, drawer_a, "desktop: step1")

        # Step 2: create account, upload the active profile, reach Synced.
        drawer_a.locator('input[name="account-email"]').fill(EMAIL)
        drawer_a.locator('input[name="account-password"]').fill(PASSWORD)
        drawer_a.get_by_role("button", name="Create account", exact=True).click()
        expect(drawer_a.locator(".account-email strong")).to_have_text(EMAIL)
        expect(drawer_a.get_by_role("button", name="Upload active profile", exact=True)).to_be_visible()
        drawer_a.get_by_role("button", name="Upload active profile", exact=True).click()
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")
        expect(profile_card(page_a, "Player 1", "Cloud")).to_have_count(1)

        # Step 3: new save + action, Saved locally -> Synced, reload persistence.
        drawer_a.get_by_role("button", name="New save", exact=True).click()
        expect(drawer_a.locator(".account-status")).to_have_text("Saved locally")
        expect(save_row(page_a, "Save 2")).to_be_visible()
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")
        close_drawer(page_a)

        card_a = page_a.get_by_test_id("play-project")
        card_a.get_by_role("button", name=re.compile(r"^Build Early Bird")).click()
        pause_a = card_a.get_by_role("button", name="Pause building", exact=True)
        expect(pause_a).to_be_visible()
        pause_a.click()
        time_controls_a = page_a.get_by_role("group", name="Time controls")
        expect(time_controls_a).to_be_visible()
        before_day = day_text(page_a)
        time_controls_a.get_by_role("button", name="Next day", exact=True).click()
        expect(page_a.locator(".hud")).to_contain_text(
            f"Day {next_day_number(before_day) + 1}"
        )
        desktop_day = day_text(page_a)
        desktop_cash = cash_text(page_a)
        assert desktop_day != before_day, "next day did not advance"

        drawer_a = open_data(page_a)
        expect(drawer_a.locator(".account-status")).to_have_text("Saved locally")
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")
        close_drawer(page_a)
        page_a.reload()
        expect(page_a.get_by_test_id("play-project")).to_be_visible()
        assert day_text(page_a) == desktop_day, "day did not persist after reload"
        assert cash_text(page_a) == desktop_cash, "cash did not persist after reload"
        drawer_a = open_data(page_a)
        expect(save_row(page_a, "Save 2")).to_be_visible()
        expect(save_row(page_a, "Save 2").locator(".pill")).to_have_text("Active")
        close_drawer(page_a)

        # Step 4: phone signs in, reconciles cloud profile, switches and sees state.
        page_b.goto(origin)
        expect(page_b.get_by_test_id("play-project")).to_be_visible()
        drawer_b = open_data(page_b)
        drawer_b.locator('input[name="account-email"]').fill(EMAIL)
        drawer_b.locator('input[name="account-password"]').fill(PASSWORD)
        drawer_b.get_by_role("button", name="Sign in", exact=True).click()
        expect(drawer_b.locator(".account-email strong")).to_have_text(EMAIL)
        expect(profile_card(page_b, "Player 1", "Cloud")).to_have_count(1)
        cloud_card_b = profile_card(page_b, "Player 1", "Cloud")
        cloud_card_b.get_by_role("button", name="Switch to Player 1", exact=True).click()
        expect(drawer_b.locator("p.notice")).to_have_text("Switched to Player 1.")
        expect(drawer_b.locator(".account-status")).to_have_text("Synced")
        expect(save_row(page_b, "Save 2")).to_be_visible()
        close_drawer(page_b)
        assert day_text(page_b) == desktop_day, "phone cloud save has wrong day"
        assert cash_text(page_b) == desktop_cash, "phone cloud save has wrong cash"
        drawer_b = open_data(page_b)
        check_phone_data_layout(page_b, drawer_b, "phone: step4 Data")
        close_drawer(page_b)

        # Step 5: offline reload boots from the service worker; local play works.
        wait_controller(page_b)
        context_b.set_offline(True)
        page_b.reload()
        expect(page_b.get_by_test_id("play-project")).to_be_visible()
        assert day_text(page_b) == desktop_day, "offline cached save lost day"
        assert cash_text(page_b) == desktop_cash, "offline cached save lost cash"
        offline_before = day_text(page_b)
        page_b.get_by_role("group", name="Time controls").get_by_role(
            "button", name="Next day", exact=True
        ).click()
        expect(page_b.locator(".hud")).to_contain_text(
            f"Day {next_day_number(offline_before) + 1}"
        )
        drawer_b = open_data(page_b)
        expect(drawer_b.locator(".account-status")).to_have_text("Offline — saved locally")
        dialogs_b.prompts.append("Phone edit")
        save_row(page_b, "Save 2").get_by_role("button", name="Rename", exact=True).click()
        expect(drawer_b.locator("p.notice")).to_have_text('Renamed save to "Phone edit".')
        assert dialogs_b.last()["type"] == "prompt"
        assert dialogs_b.last()["message"] == "Rename save"
        page_b.wait_for_timeout(1800)
        expect(drawer_b.locator(".account-status")).to_have_text("Offline — saved locally")
        expect(save_row(page_b, "Phone edit")).to_be_visible()

        # Step 6: revision conflict creates a named copy and keeps both saves.
        drawer_a = open_data(page_a)
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")
        dialogs_a.prompts.append("Desktop edit")
        save_row(page_a, "Save 2").get_by_role("button", name="Rename", exact=True).click()
        expect(drawer_a.locator("p.notice")).to_have_text('Renamed save to "Desktop edit".')
        expect(drawer_a.locator(".account-status")).to_have_text("Saved locally")
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")
        expect(save_row(page_a, "Desktop edit")).to_be_visible()
        close_drawer(page_a)

        context_b.set_offline(False)
        drawer_b.get_by_role("button", name="Sync now", exact=True).click()
        conflict_pattern = re.compile(
            r"^Conflict copy created — Player 1 \(conflict \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$"
        )
        expect(drawer_b.locator(".account-status")).to_have_text(conflict_pattern)
        conflict_status = drawer_b.locator(".account-status").inner_text()
        conflict_name = conflict_status.removeprefix("Conflict copy created — ")
        assert re.match(
            r"^Player 1 \(conflict \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$", conflict_name
        ), f"unexpected conflict copy name: {conflict_name}"
        expect(drawer_b.locator("p.notice")).to_contain_text(conflict_name)
        expect(profile_card(page_b, "Player 1", "Cloud")).to_have_count(1)
        expect(profile_card(page_b, conflict_name, "Cloud")).to_have_count(1)
        expect(save_row(page_b, "Desktop edit")).to_be_visible()
        expect(save_row(page_b, "Desktop edit").locator(".pill")).to_have_text("Active")

        profile_card(page_b, conflict_name, "Cloud").get_by_role(
            "button", name=f"Switch to {conflict_name}", exact=True
        ).click()
        expect(drawer_b.locator("p.notice")).to_have_text(f"Switched to {conflict_name}.")
        expect(drawer_b.locator(".account-status")).to_have_text("Synced")
        expect(save_row(page_b, "Phone edit")).to_be_visible()
        expect(save_row(page_b, "Phone edit").locator(".pill")).to_have_text("Active")

        profile_card(page_b, "Player 1", "Cloud").get_by_role(
            "button", name="Switch to Player 1", exact=True
        ).click()
        expect(drawer_b.locator("p.notice")).to_have_text("Switched to Player 1.")
        expect(save_row(page_b, "Desktop edit")).to_be_visible()
        expect(save_row(page_b, "Phone edit")).to_have_count(0)
        expect(drawer_b.locator(".account-status")).to_have_text(conflict_pattern)

        # Step 7: exports/imports, profile and save management.
        drawer_a = open_data(page_a)
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")
        with page_a.expect_download() as save_download_info:
            drawer_a.get_by_role("button", name="Export .hdsave", exact=True).click()
        save_download = save_download_info.value
        assert save_download.suggested_filename == "Desktop-edit.hdsave", (
            f"unexpected save filename: {save_download.suggested_filename}"
        )
        save_file = os.path.join(tempdir, "desktop-edit.hdsave")
        save_download.save_as(save_file)
        with open(save_file, "rb") as handle:
            save_bytes = handle.read()
        assert len(save_bytes) > 0 and save_bytes[:2] == b"\x1f\x8b", "bad .hdsave"
        expect(drawer_a.locator("p.notice")).to_have_text("Exported Desktop-edit.hdsave.")

        with page_a.expect_download() as profile_download_info:
            drawer_a.get_by_role("button", name="Export .hdprofile", exact=True).click()
        profile_download = profile_download_info.value
        assert profile_download.suggested_filename == "Player-1.hdprofile", (
            f"unexpected profile filename: {profile_download.suggested_filename}"
        )
        profile_file = os.path.join(tempdir, "player-1.hdprofile")
        profile_download.save_as(profile_file)
        with open(profile_file, "rb") as handle:
            profile_bytes = handle.read()
        assert len(profile_bytes) > 0 and profile_bytes[:2] == b"\x1f\x8b", "bad .hdprofile"
        expect(drawer_a.locator("p.notice")).to_have_text("Exported Player-1.hdprofile.")

        dialogs_a.prompts.append("Original edit")
        save_row(page_a, "Desktop edit").get_by_role(
            "button", name="Rename", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text('Renamed save to "Original edit".')
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")

        drawer_a.locator('input[aria-label="Import save file"]').set_input_files(save_file)
        expect(drawer_a.locator("p.notice")).to_have_text('Imported save "Desktop edit".')
        expect(page_a.locator('ul[aria-label="Saves"] li')).to_have_count(3)
        expect(save_row(page_a, "Desktop edit")).to_be_visible()
        expect(save_row(page_a, "Original edit")).to_be_visible()
        expect(drawer_a.locator(".account-status")).to_have_text("Synced")

        drawer_a.locator('input[aria-label="Import profile file"]').set_input_files(
            profile_file
        )
        expect(drawer_a.locator("p.notice")).to_have_text('Imported profile "Player 1".')
        expect(profile_card(page_a, "Player 1", "Local")).to_have_count(1)
        expect(profile_card(page_a, "Player 1", "Cloud")).to_have_count(1)
        expect(profile_card(page_a, "Player 1", "Local")).to_have_attribute(
            "aria-current", "true"
        )
        expect(save_row(page_a, "Desktop edit")).to_be_visible()

        dialogs_a.prompts.append("Local Solo")
        drawer_a.get_by_role("button", name="New profile", exact=True).click()
        expect(drawer_a.locator("p.notice")).to_have_text("Switched to Local Solo.")
        assert dialogs_a.last()["type"] == "prompt"
        assert dialogs_a.last()["message"] == "New profile name"
        expect(profile_card(page_a, "Local Solo", "Local")).to_have_attribute(
            "aria-current", "true"
        )
        expect(page_a.locator('ul[aria-label="Saves"] li')).to_have_count(1)
        solo_initial = drawer_a.locator(
            'ul[aria-label="Saves"] li .mini-head strong'
        ).first.inner_text()

        dialogs_a.prompts.append("Solo save")
        save_row(page_a, solo_initial).get_by_role(
            "button", name="Rename", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text('Renamed save to "Solo save".')
        expect(save_row(page_a, "Solo save")).to_be_visible()

        drawer_a.get_by_role("button", name="New save", exact=True).click()
        expect(drawer_a.locator("p.notice")).to_have_text(
            "Started a new studio save. Your portfolio is kept."
        )
        expect(page_a.locator('ul[aria-label="Saves"] li')).to_have_count(2)
        second_save_row = drawer_a.locator('ul[aria-label="Saves"] li').filter(
            has=page_a.locator(".pill", has_text="Active")
        )
        expect(second_save_row).to_have_count(1)
        second_save_name = second_save_row.locator(".mini-head strong").inner_text()

        dialogs_a.clear()
        dialogs_a.confirm_accept = True
        save_row(page_a, second_save_name).get_by_role(
            "button", name="Delete", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text(
            f'Deleted save "{second_save_name}".'
        )
        assert dialogs_a.last()["type"] == "confirm"
        assert dialogs_a.last()["message"] == (
            f'Delete save "{second_save_name}"? This cannot be undone.'
        )
        expect(page_a.locator('ul[aria-label="Saves"] li')).to_have_count(1)
        expect(save_row(page_a, "Solo save").locator(".pill")).to_have_text("Active")

        dialogs_a.prompts.append("Local Solo Renamed")
        profile_card(page_a, "Local Solo", "Local").get_by_role(
            "button", name="Rename profile", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text(
            'Renamed profile to "Local Solo Renamed".'
        )
        assert dialogs_a.last()["type"] == "prompt"
        assert dialogs_a.last()["message"] == "Rename profile"
        expect(profile_card(page_a, "Local Solo Renamed", "Local")).to_have_attribute(
            "aria-current", "true"
        )

        profile_card(page_a, "Player 1", "Local").get_by_role(
            "button", name="Switch to Player 1", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text("Switched to Player 1.")
        expect(profile_card(page_a, "Player 1", "Local")).to_have_attribute(
            "aria-current", "true"
        )
        expect(save_row(page_a, "Desktop edit")).to_be_visible()

        dialogs_a.clear()
        dialogs_a.confirm_accept = True
        profile_card(page_a, "Player 1", "Local").get_by_role(
            "button", name="Delete profile", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text("Switched to Player 1.")
        assert dialogs_a.last()["type"] == "confirm"
        assert dialogs_a.last()["message"] == (
            'Delete profile "Player 1" and all its saves? This cannot be undone.'
        )
        expect(profile_card(page_a, "Player 1", "Local")).to_have_count(0)
        expect(profile_card(page_a, "Player 1", "Cloud")).to_have_attribute(
            "aria-current", "true"
        )

        profile_card(page_a, "Local Solo Renamed", "Local").get_by_role(
            "button", name="Switch to Local Solo Renamed", exact=True
        ).click()
        expect(drawer_a.locator("p.notice")).to_have_text("Switched to Local Solo Renamed.")
        expect(save_row(page_a, "Solo save")).to_be_visible()
        check_desktop_data_layout(page_a, drawer_a, "desktop: step7 end")
        assert not page_errors_a, f"desktop page errors: {page_errors_a}"
        assert not console_errors_a, f"desktop console errors: {console_errors_a}"
        close_drawer(page_a)
        context_a.close()

        # Step 8: phone creates a local profile, signs out/in, deletes account.
        dialogs_b.prompts.append("Phone local")
        drawer_b.get_by_role("button", name="New profile", exact=True).click()
        expect(drawer_b.locator("p.notice")).to_have_text("Switched to Phone local.")
        assert dialogs_b.last()["type"] == "prompt"
        assert dialogs_b.last()["message"] == "New profile name"
        expect(profile_card(page_b, "Phone local", "Local")).to_have_attribute(
            "aria-current", "true"
        )
        expect(page_b.locator('ul[aria-label="Saves"] li')).to_have_count(1)
        phone_local_save = drawer_b.locator(
            'ul[aria-label="Saves"] li .mini-head strong'
        ).first.inner_text()

        dialogs_b.clear()
        confirm_before_signout = dialogs_b.confirm_count()
        drawer_b.get_by_role("button", name="Sign out", exact=True).click()
        expect(drawer_b.locator("p.notice")).to_have_text("Signed out.")
        assert dialogs_b.confirm_count() == confirm_before_signout, (
            "clean sign-out prompted for unsynced changes"
        )
        expect(drawer_b.locator(".account-email")).to_have_count(0)
        expect(page_b.locator("article.mini-card .pill", has_text="Cloud")).to_have_count(0)
        expect(profile_card(page_b, conflict_name, "Cloud")).to_have_count(0)
        expect(profile_card(page_b, "Player 1", "Local")).to_have_count(1)
        expect(profile_card(page_b, "Phone local", "Local")).to_have_count(1)

        profile_card(page_b, "Phone local", "Local").get_by_role(
            "button", name="Switch to Phone local", exact=True
        ).click()
        expect(drawer_b.locator("p.notice")).to_have_text("Switched to Phone local.")
        expect(save_row(page_b, phone_local_save)).to_be_visible()
        check_phone_data_layout(page_b, drawer_b, "phone: step8 signed out")

        drawer_b.locator('input[name="account-email"]').fill(EMAIL)
        drawer_b.locator('input[name="account-password"]').fill(PASSWORD)
        drawer_b.get_by_role("button", name="Sign in", exact=True).click()
        expect(drawer_b.locator(".account-email strong")).to_have_text(EMAIL)
        expect(page_b.locator("article.mini-card .pill", has_text="Cloud")).to_have_count(2)
        expect(profile_card(page_b, "Player 1", "Cloud")).to_have_count(1)
        expect(profile_card(page_b, conflict_name, "Cloud")).to_have_count(1)
        expect(profile_card(page_b, "Phone local", "Local")).to_have_count(1)
        expect(profile_card(page_b, "Player 1", "Local")).to_have_count(1)

        drawer_b.locator('input[name="account-delete-password"]').fill(PASSWORD)
        drawer_b.get_by_role("button", name="Delete account", exact=True).click()
        expect(drawer_b.locator("p.notice")).to_have_text(
            "Account deleted. Local profiles are kept."
        )
        expect(drawer_b.locator(".account-email")).to_have_count(0)
        expect(page_b.locator("article.mini-card .pill", has_text="Cloud")).to_have_count(0)
        expect(profile_card(page_b, conflict_name, "Cloud")).to_have_count(0)
        expect(profile_card(page_b, "Phone local", "Local")).to_have_count(1)
        expect(profile_card(page_b, "Player 1", "Local")).to_have_count(1)
        check_phone_data_layout(page_b, drawer_b, "phone: step8 deleted account")
        assert not page_errors_b, f"phone page errors: {page_errors_b}"

        # Step 9/10: no dialogue provider calls all run; clean up.
        dialogue_calls = [url for _, _, url in requests if "/api/dialogue" in url]
        assert not dialogue_calls, f"unexpected dialogue calls: {dialogue_calls}"
        print(f"Recorded {len(requests)} network requests; zero /api/dialogue calls")
        print("Accounts + sync + PWA passed")
finally:
    server.terminate()
    try:
        server.wait(timeout=10)
    except Exception:
        server.kill()
        server.wait(timeout=10)
    shutil.rmtree(tempdir, ignore_errors=True)
