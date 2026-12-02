"""Browser gate. Run from sourcefate with Playwright installed and the Pages route served."""

import argparse
import io
import json
from pathlib import Path
import re
from urllib.parse import parse_qsl, urlencode, urlsplit
from time import monotonic
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:3000/sourcefate/")
    parser.add_argument("--pair", choices=("dr2-dr3", "dr3-dr4"), help="Override the app default release pair.")
    parser.add_argument("--chromium", help="Use the system Chromium executable.")
    parser.add_argument("--pin-file", type=Path, help="A Chromium SPKI pin list for the sandbox's verified proxy certificates.")
    parser.add_argument("--fixture", type=Path, help="Optional folder with an ID-trap fixture pack.")
    parser.add_argument("--screenshots", type=Path)
    return parser.parse_args()


def field_url(opts, field="beehive"):
    target = urlsplit(opts.url)
    query = dict(parse_qsl(target.query))
    query["field"] = field
    if opts.pair:
        query["pair"] = opts.pair
    return target._replace(query=urlencode(query), fragment="").geturl()


def check_field(page, url, name):
    start = monotonic()
    page.goto(url, wait_until="commit")
    expect(page.locator("#ticker")).to_contain_text("kept their ID", timeout=12000)
    ticker_ms = round(1000 * (monotonic() - start))
    expect(page.locator("#explorer")).to_be_visible(timeout=30_000)
    load_ms = round(1000 * (monotonic() - start))
    expect(page.locator("#field-heading")).to_have_text(name)
    print(f"{name}: ticker {ticker_ms} ms, explorer {load_ms} ms", flush=True)
    return page.locator("#ticker").inner_text()


def check_exports(page, expected):
    with page.expect_download() as zipped:
        page.locator("#export-csv").click()
    with ZipFile(zipped.value.path()) as archive:
        assert archive.testzip() is None
        assert expected in archive.read("ids.csv").decode()
        meta = json.loads(archive.read("meta.json"))
        assert expected in meta["export"]["olderIds"]
        assert meta["queries"] or meta["endpoint"] == "fixture"
    with page.expect_download() as votable:
        page.locator("#export-votable").click()
    document = Path(votable.value.path()).read_text()
    assert expected in document and "meta.json" in document
    try:
        from astropy.io.votable import parse_single_table
    except ImportError:
        return
    parsed = parse_single_table(io.BytesIO(document.encode())).to_table()
    assert str(parsed["older_id"][0]) == expected


def main():
    opts = arguments()
    if opts.screenshots:
        opts.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        args = ["--no-sandbox", "--enable-unsafe-swiftshader"]
        if opts.pin_file:
            args.append("--ignore-certificate-errors-spki-list=" + opts.pin_file.read_text().strip())
        browser = playwright.chromium.launch(executable_path=opts.chromium, args=args)
        context = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        ticker = check_field(page, field_url(opts), "Beehive Cluster")
        old, new = re.findall(r"DR[234]", page.locator("#release-label").inner_text())
        if opts.pair:
            assert f"{old.lower()}-{new.lower()}" == opts.pair
        expect(page.locator("#stars")).to_have_attribute("data-renderer", "webgl2")
        page.locator("#run").click()
        expect(page.locator("#sql-status")).to_have_text("1 row")
        counts = [int(cell.inner_text()) for cell in page.locator("#sql-result td").all()]
        assert f"{counts[0]:,} {old}" in ticker and f"{counts[1]:,} {new}" in ticker
        if counts[2]:
            assert f"{counts[2]:,} all-source only" in ticker
        assert f"{counts[3]:,} ID traps" in ticker
        old_id = page.locator("#lineage-card dd").first.inner_text()
        assert int(old_id) > 2**53
        page.locator("#ids").fill(old_id)
        page.locator("#check-form button").click()
        expect(page.locator("#check-status")).to_contain_text("1 of 1")
        check_exports(page, old_id)

        page.get_by_role("button", name=f"Show {new}").click()
        expect(page.locator("#sky-stamp")).to_contain_text(new)
        intervals = page.evaluate("""async () => {
            const transitions = [];
            const observer = new MutationObserver(() => transitions.push(performance.now()));
            observer.observe(document.querySelector('#sky-stamp'), { childList: true });
            const flip = document.querySelector('#flip');
            for (let i = 0; i < 14; i++) {
                flip.click();
                await new Promise(resolve => setTimeout(resolve, 95));
            }
            await new Promise(resolve => setTimeout(resolve, 550));
            observer.disconnect();
            return transitions.slice(1).map((time, i) => time - transitions[i]);
        }""")
        assert all(value >= 500 for value in intervals), intervals
        expect(page.locator("#sky-stamp")).to_contain_text(new)
        ribbon = page.locator('#ribbon button[data-kind]')
        ribbon.first.click()
        expect(page.locator("#selection-summary")).to_contain_text("selected")
        page.get_by_role("button", name="≥ +2").first.click()
        expect(page.locator("#selection-summary")).to_contain_text("selected")
        page.locator("#clear").click()
        before_next = page.locator("#lineage-card dd").first.inner_text()
        page.locator("#next").click()
        expect(page.locator("#lineage-card dd").first).not_to_have_text(before_next)
        saved_id = page.locator("#lineage-card dd").first.inner_text()
        permalink = page.evaluate("""async () => {
            const { stateURL } = await import('./src/state.js');
            return stateURL(Object.fromEntries(new URL(location.href).searchParams));
        }""")
        if opts.screenshots:
            page.screenshot(path=opts.screenshots / "desktop.png")
            page.locator("#blink").screenshot(path=opts.screenshots / "blink.png")
        fresh = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
        mobile = fresh.new_page()
        assert check_field(mobile, permalink, "Beehive Cluster") == ticker
        expect(mobile.locator("#lineage-card dd").first).to_have_text(saved_id)
        expect(mobile.locator("#sky-stamp")).to_contain_text(new)
        assert mobile.evaluate("document.documentElement.scrollWidth === window.innerWidth")
        mobile.locator("#theme").click()
        expect(mobile.locator("html")).to_have_attribute("data-theme", "light")
        if opts.screenshots:
            mobile.screenshot(path=opts.screenshots / "mobile.png")
        fresh.close()

        page.wait_for_function("""async () => {
            const keys = (await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()))).flat();
            return ['beehive','omega-cen','ngp'].every(field => keys.some(key => key.url.includes(field + '/links.parquet')))
        }""", timeout=20000)
        context.set_offline(True)
        trap = None
        for slug, name in [("omega-cen", "Omega Centauri"), ("ngp", "North Galactic Pole"), ("beehive", "Beehive Cluster")]:
            check_field(page, field_url(opts, slug), name)
            if trap is None:
                page.locator("#saved").select_option("traps")
                page.locator("#run").click()
                expect(page.locator("#sql-status")).to_have_text(re.compile(r"^\d+ rows?$|^Showing"))
                if not page.locator("#sql-result tbody tr").count():
                    continue
                trap = page.locator("#sql-result tbody tr").first.locator("td").last.inner_text().split()[0]
                page.locator("#ids").fill(trap)
                page.locator("#check-form button").click()
                expect(page.locator("#id-results")).to_contain_text("id_trap")
                print(f"Published-link ID trap: {trap}", flush=True)
        if trap is None and not opts.fixture:
            print("No bundled ID traps. Run with --fixture to verify the browser's trap display.", flush=True)
        context.set_offline(False)
        if opts.fixture:
            pack = [str(file) for file in opts.fixture.iterdir() if file.suffix in (".parquet", ".json")]
            page.locator("#pack-files").set_input_files(pack)
            expect(page.locator("#drop-status")).to_have_text("Local pack loaded.", timeout=25_000)
            fixture_meta = json.loads((opts.fixture / "meta.json").read_text())
            if fixture_meta.get("linkScope") == "selected":
                expect(page.locator("#scope-caveat")).to_be_visible()
                expected = json.loads((opts.fixture / "summary.json").read_text())
                page.locator("#saved").select_option("counts")
                page.locator("#run").click()
                expect(page.locator("#sql-status")).to_have_text("1 row")
                census = dict(zip(
                    [cell.inner_text() for cell in page.locator("#sql-result th").all()],
                    [int(cell.inner_text()) for cell in page.locator("#sql-result td").all()],
                ))
                assert census == expected and census["bAll"] > 0
            trap = "9007199254741002"
            page.locator("#ids").fill(trap)
            page.locator("#check-form button").click()
            expect(page.locator("#id-results")).to_contain_text("id_trap")
            check_exports(page, trap)
        assert not errors, errors
        browser.close()

        fallback = playwright.chromium.launch(executable_path=opts.chromium, args=[*args, "--disable-webgl"])
        page = fallback.new_page(reduced_motion="reduce")
        page.add_init_script("""delete Navigator.prototype.gpu;
            Document.prototype.startViewTransition = undefined;
            const supports = CSS.supports.bind(CSS);
            CSS.supports = (...args) => String(args[0]).includes('anchor') ? false : supports(...args);""")
        check_field(page, field_url(opts), "Beehive Cluster")
        expect(page.locator("#stars")).to_have_attribute("data-renderer", "canvas2d")
        page.locator("#flip").click()
        expect(page.locator("#sky-stamp")).to_contain_text(new)
        fallback.close()
        print("Browser gates passed.", flush=True)


if __name__ == "__main__":
    main()
