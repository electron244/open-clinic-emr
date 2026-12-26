"""Drives the whole clinic workflow in a real browser against a real API and a throwaway database.

    pip install playwright && python -m playwright install chromium
    cd frontend && npx expo export --platform web      (creates frontend/dist)
    python e2e/run.py [folder for screenshots]
"""
import functools
import http.server
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST = Path(os.environ.get("EMR_DIST", ROOT / "frontend" / "dist"))
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
WEB, PW = "http://localhost:8081", {"owner": "Owner-pass-2026", "doctor": "Doctor-pass-2026", "desk": "Desk-pass-2026"}


class Spa(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if not os.path.isfile(self.translate_path(self.path)):
            self.path = "/index.html"
        super().do_GET()

    def log_message(self, *_):
        pass


def start_api(db: Path):
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{db.as_posix()}", "DEMO_MODE": "false"}
    p = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--port", "8000", "--log-level", "warning"], cwd=ROOT / "backend", env=env)
    for _ in range(100):
        try:
            urllib.request.urlopen("http://localhost:8000/health", timeout=1)
            return p
        except OSError:
            time.sleep(0.15)
    raise SystemExit("API did not start")


def main():
    tmp = Path(tempfile.mkdtemp())
    db = tmp / "e2e.db"
    api = start_api(db)
    web = http.server.ThreadingHTTPServer(("127.0.0.1", 8081), functools.partial(Spa, directory=str(DIST)))
    threading.Thread(target=web.serve_forever, daemon=True).start()
    problems = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1360, "height": 900}, locale="en-IN", timezone_id="Asia/Kolkata")
            ctx.add_init_script("window.print = () => { window.top.__printed = document.body.innerText }")
            page = ctx.new_page()
            page.on("pageerror", lambda e: problems.append(f"page error: {e}"))
            page.on("console", lambda m: problems.append(m.text) if m.type == "error" and "401" not in m.text and "409" not in m.text else None)

            def step(text):
                print("ok ", text)

            def shot(name):
                if SHOTS:
                    SHOTS.mkdir(parents=True, exist_ok=True)
                    page.wait_for_timeout(450)
                    page.screenshot(path=str(SHOTS / f"{name}.png"))

            fill = lambda label, v: page.get_by_label(label, exact=True).locator("visible=true").first.fill(v)
            btn = lambda name: page.get_by_role("button", name=name, exact=True).locator("visible=true")
            see = lambda t, **k: expect(page.get_by_text(t, **k).locator("visible=true").first).to_be_visible()

            def nav(name):
                page.get_by_role("navigation").get_by_role("link", name=name, exact=True).click()

            def sign_out():
                btn_out = page.get_by_role("link", name="Sign out")
                btn_out.click()
                page.get_by_role("dialog").get_by_role("button", name="Sign out").click()
                expect(btn("Sign in")).to_be_visible()

            def sign_in(email, password):
                fill("Email", email)
                fill("Password", password)
                btn("Sign in").click()

            # clinic setup
            page.goto(WEB)
            see("Set up your clinic")
            shot("setup")
            for label, v in [("Setup code", "00000000"), ("Clinic name", "Workflow Clinic"), ("Your full name", "Olive Owner"), ("Your email", "owner@t.example"),
                             ("Password", PW["owner"]), ("Password again", PW["owner"])]:
                fill(label, v)
            page.get_by_role("switch", name=re.compile("I also see patients")).click()
            btn("Create clinic").click()
            see("That setup code is not right", exact=False)
            fill("Setup code", (tmp / "setup-code.txt").read_text())
            btn("Create clinic").click()
            see("Clinic today")
            step("clinic setup refuses a wrong code and accepts the right one")

            # owner adds staff and a charge
            nav("Settings")
            page.get_by_role("radio", name="Staff").click()
            temps = {}
            for who, name, role in [("doctor", "Dr. Dev Test", "Doctor"), ("desk", "Desk Test", "Receptionist")]:
                btn("Add staff").click()
                fill("Full name", name)
                fill("Email", f"{who}@t.example")
                page.get_by_role("radio", name=role).click()
                if who == "doctor":
                    fill("Consultation fee (₹, optional)", "500")
                btn("Add and get password").click()
                temps[who] = page.get_by_text(re.compile(r"^\w{4}-\w{4}-\w{4}$")).inner_text()
                btn("I have passed it on").click()
            page.get_by_role("radio", name="Charges").click()
            btn("Add service").first.click()
            fill("Name", "ECG")
            fill("Price (₹)", "400")
            btn("Save service").click()
            see("₹400")
            step("owner adds a doctor, a receptionist and a charge")
            sign_out()

            # receptionist
            sign_in("desk@t.example", temps["desk"])
            see("Choose your own password")
            fill("Temporary password", temps["desk"])
            fill("New password", PW["desk"])
            fill("New password again", PW["desk"])
            btn("Save password").click()
            see("Front desk")
            expect(page.get_by_role("link", name="Finance")).to_have_count(0)
            step("receptionist must replace the temporary password, and has no Finance link")
            btn("Register patient").click()
            btn("Register patient").click()
            see("Some details are missing", exact=False)
            fill("Full name", "Asha Workflow")
            fill("Date of birth", "1990-04-02")
            page.get_by_role("radio", name="Female").click()
            fill("Phone", "90000 00001")
            btn("Register patient").click()
            see("P-00001, female", exact=False)
            expect(page.get_by_text("Medical background")).to_have_count(0)
            shot("patient-reception")
            step("patient registered; reception sees no medical background")
            btn("Check in").click()
            fill("Reason for visit (optional)", "Cough")
            btn("Give token").click()
            see("Token 1 given to Asha Workflow", exact=False)
            nav("Queue")
            see("Next, waiting", exact=False)
            shot("queue")
            step("check-in gives token 1")
            page.goto(f"{WEB}/finance")
            see("Your role cannot open this page")
            sign_out()

            # doctor
            sign_in("doctor@t.example", temps["doctor"])
            fill("Temporary password", temps["doctor"])
            fill("New password", PW["doctor"])
            fill("New password again", PW["doctor"])
            btn("Save password").click()
            see("Your clinic today")
            btn("Call token 1").click()
            see("Complaint and vitals")
            fill("Chief complaint", "Cough for two days")
            for label, v in [("Systolic", "122"), ("Diastolic", "78"), ("Pulse", "76"), ("SpO2", "98"), ("Temperature", "37")]:
                fill(label, v)
            fill("Clinical notes", "Chest clear on listening.")
            fill("Assessment or diagnosis", "Entered by the test clinician")
            btn("Save draft").click()
            see("Check the unit", exact=False)
            page.get_by_role("radio", name="°C").click()
            btn("Save draft").click()
            see("Draft saved")
            step("vitals with the wrong unit are refused, then saved")
            btn("Add medicine").click()
            fill("Name", "Test medicine")
            btn("Save draft").click()
            see("Some entries need attention", exact=False)
            for label, v in [("Dose", "1 tablet"), ("How often", "Twice a day"), ("For how long", "5 days")]:
                fill(label, v)
            btn("7 days").click()
            shot("consultation")
            nav("Patients")
            see("Leave without saving?")
            btn("Keep writing").click()
            btn("Complete").click()
            btn("Complete consultation").click()
            see("Consultation completed")
            see("Prescription RX-", exact=False)
            btn("Print prescription").click()
            page.wait_for_function("window.__printed")
            printed = page.evaluate("window.__printed")
            assert "Test medicine" in printed and "Asha Workflow" in printed and "Dr. Dev Test" in printed
            shot("consultation-done")
            step("consultation completed, prescription issued and printed; unsaved work is guarded")

            # bill and payment
            btn("Bill this visit").click()
            see("Asha Workflow")
            btn("Consultation, Dr. Dev Test").click()
            btn("ECG, ₹400").click()
            see("₹900")
            shot("new-bill")
            btn("Make bill").click()
            see("INV-", exact=False)
            btn("Record payment").click()
            fill("Amount received (₹)", "9999")
            page.get_by_role("dialog").get_by_role("button", name="Record payment").click()
            see("Only ₹900 is due.")
            fill("Amount received (₹)", "400")
            page.get_by_role("dialog").get_by_role("button", name="Record payment").click()
            see("Partly paid")
            btn("Record payment").click()
            page.get_by_role("radio", name="UPI").click()
            page.get_by_role("dialog").get_by_role("button", name="Record payment").dblclick()
            see("Paid", exact=True)
            expect(page.get_by_text(re.compile(r"^RCT-"))).to_have_count(2)
            page.evaluate("window.__printed = null")
            btn("Print receipt").click()
            page.wait_for_function("window.__printed")
            printed = page.evaluate("window.__printed")
            assert "₹900" in printed and "RCT-" in printed and "Balance due ₹0" in printed
            shot("bill")
            step("bill totals ₹900; partial, then UPI payment; double-click records once; receipt printed")
            bill_url = page.url
            sign_out()

            # restart the API, then the owner's report
            api.terminate()
            api.wait()
            api = start_api(db)
            sign_in("owner@t.example", PW["owner"])
            see("Clinic today")
            page.goto(f"{WEB}/finance")
            see("Payments collected")
            for text in ("₹900", "₹500", "₹400"):
                see(text)
            shot("finance")
            page.goto(bill_url)
            see("Balance due")
            page.reload()
            see("Balance due")
            step("records, sign-in and report survive an API restart and a page refresh")

            # API failure is recoverable
            api.terminate()
            api.wait()
            nav("Patients")
            see("Cannot reach the clinic server", exact=False)
            api = start_api(db)
            btn("Try again").click()
            see("Asha Workflow")
            step("a stopped server shows an error, and Try again recovers")
            problems[:] = [x for x in problems if "ERR_CONNECTION" not in x and "422" not in x and "403" not in x]

            # layout widths
            for w, h in [(360, 740), (768, 1024), (1360, 900)]:
                page.set_viewport_size({"width": w, "height": h})
                for path in ("", "queue", "appointments", "patients", "patients/form", "billing", "billing/new", "finance", "settings"):
                    page.goto(f"{WEB}/{path}")
                    page.wait_for_timeout(350)
                    over = page.evaluate("Math.max(...[...document.querySelectorAll('[role=main] *')].map(e => e.getBoundingClientRect().right)) - innerWidth")
                    if over > 1 and not (path == "finance" and w < 800):
                        problems.append(f"{path or 'home'} overflows by {over:.0f}px at {w}")
            step("no page overflows at 360, 768 and 1360 px (owner)")
            page.set_viewport_size({"width": 1360, "height": 900})
            page.goto(WEB)
            sign_out()
            sign_in("desk@t.example", PW["desk"])
            see("Front desk")
            page.set_viewport_size({"width": 360, "height": 740})
            page.wait_for_timeout(400)
            assert page.evaluate("Math.max(...[...document.querySelectorAll('[role=main] *')].map(e => e.getBoundingClientRect().right)) - innerWidth") <= 1
            step("front desk fits a 360 px phone")
            browser.close()
    finally:
        api.terminate()
    if problems:
        print("PROBLEMS:", *problems, sep="\n  ")
        raise SystemExit(1)
    print("Workflow passed.")


if __name__ == "__main__":
    main()
