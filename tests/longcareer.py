"""Play a mature Port Juniper save: ship the first four commissions, then own all eight properties."""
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


def clipped_labels(city):
    return city.evaluate("""el => {
      const vw = innerWidth, vh = innerHeight, out = [];
      for (const b of el.querySelectorAll('.place')) {
        const n = b.querySelector('.name');
        if (!n) continue;
        const r = n.getBoundingClientRect();
        if (r.left < 0 || r.right > vw || r.top < 48 || r.bottom > vh)
          out.push([b.getAttribute('aria-label'), Math.round(r.left), Math.round(r.right)]);
      }
      return out;
    }""")


try:
    origin = "http://127.0.0.1:" + server.stdout.readline().strip()
    Path("output/ui").mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 1280, "height": 760})
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin)
        journal = page.get_by_role("button", name="Studio journal")
        journal.wait_for()
        # Fund the long-career purchases in this throwaway browser profile.
        page.evaluate("""async () => new Promise((resolve, reject) => {
          const open = indexedDB.open('hardlydeveloping');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('studioSaves', 'readwrite');
            const store = tx.objectStore('studioSaves');
            const get = store.get('save_main');
            get.onsuccess = () => {
              const row = get.result;
              row.studio.openingCents = 5000000;
              store.put(row);
              resolve(true);
            };
          };
        })""")
        page.reload()
        journal = page.get_by_role("button", name="Studio journal")
        journal.wait_for()
        popup = page.get_by_test_id("stage-popup")
        career = page.locator(".career")
        for index, title in enumerate(["Early Bird", "Shift Notes", "Beacon Tap", "Bread Club"]):
            print("Playing", title, flush=True)
            journal.click()
            if index > 0:
                journal_dialog = page.get_by_role(
                    "dialog", name="Studio journal"
                )
                expect(journal_dialog.get_by_test_id("ship-feedback")).to_be_visible()
                expect(journal_dialog.get_by_test_id("reception")).to_contain_text(
                    "fans"
                )
                expect(
                    journal_dialog.get_by_role("list", name="Release critics")
                ).to_be_visible()
                expect(
                    journal_dialog.get_by_test_id("staff-reactions")
                ).to_contain_text("Avery Chen")
                expect(
                    journal_dialog.get_by_test_id("staff-reactions")
                ).to_contain_text("We hit the date and every check held")
            career.get_by_role("button", name="Read " + title).click()
            popup.get_by_role("button", name="Accept " + title).click()
            popup.get_by_role("button", name="Open pinboard").click()
            decision = popup.get_by_test_id("midbuild-decision-popup")
            if index == 0:
                expect(decision).to_be_visible()
                expect(decision).to_contain_text("Add a signature polish pass")
                expect(decision).to_contain_text("Trim scope to ship sooner")
                expect(decision).to_contain_text("Fee +")
                expect(decision).to_contain_text("reception 96 (hit)")
                expect(decision).to_contain_text("reception 84 (solid)")
                expect(decision).to_contain_text("No answer before the build finishes")
                expect(decision).to_contain_text("docks 5 reception points")
            option = (
                "Add a signature polish pass"
                if index < 3
                else "Trim scope to ship sooner"
            )
            decision.get_by_role("button", name=re.compile(option)).click()
            expect(popup.get_by_test_id("midbuild-chosen-popup")).to_contain_text(
                option
            )
            next_day = popup.get_by_role("button", name="Next day")
            for _ in range(6):
                if not next_day.count():
                    break
                before = popup.get_by_role("progressbar").get_attribute("aria-valuenow")
                next_day.click()
                expect(popup.get_by_role("progressbar")).not_to_have_attribute("aria-valuenow", before)
            popup.get_by_role("button", name=re.compile("^B ·")).click()
            popup.get_by_role("button", name="Create starter & review").click()
            popup.get_by_role("button", name=re.compile("^Approve ver_")).click()
            popup.get_by_role("button", name=re.compile("^Deliver & settle")).click()
            if index != 3:
                expect(popup).to_contain_text("Delivered & settled")
                page.keyboard.press("Escape")
                page.reload()
                journal = page.get_by_role("button", name="Studio journal")
                journal.wait_for()
        results = page.get_by_test_id("campaign-results")
        expect(results).to_be_visible()
        results.get_by_role("button", name="Keep playing").click()
        page.reload()
        page.get_by_role("button", name="City", exact=True).click()
        city = page.get_by_role("region", name="City map")
        city.get_by_role("button", name=re.compile("^Next week")).wait_for()
        for name in ["Games", "Health", "IT apps", "Retail", "Learning", "Lot 01", "Lot 02", "Social"]:
            city.get_by_role("button", name=name, exact=True).click()
            city.get_by_role("button", name=re.compile("^(Buy|Construct) ·")).click()
            expect(city.locator("header")).to_contain_text("owned")
        expect(city.locator("header")).to_contain_text("8 / 8 owned")
        expect(page.get_by_test_id("city-reception")).to_contain_text("fans")
        expect(page.get_by_test_id("city-reception")).to_contain_text("offers +")
        expect(page.get_by_test_id("city-reaction")).to_contain_text("Avery Chen")
        city.get_by_role("button", name="Close property").click()
        page.wait_for_timeout(500)
        assert not clipped_labels(city), clipped_labels(city)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.screenshot(path="output/ui/longcareer-desktop.png")
        city.get_by_role("button", name=re.compile("^Next week")).click()
        page.wait_for_timeout(400)
        expect(city.locator(".change")).to_have_count(9)
        page.screenshot(path="output/ui/longcareer-week.png")
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(450)
        assert not clipped_labels(city), clipped_labels(city)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.screenshot(path="output/ui/longcareer-mobile.png")
        assert not errors, errors
        browser.close()
        print("Long career: all eight properties, weekly costs, ledger labels and phone layout passed")
finally:
    server.terminate()
    server.wait()
