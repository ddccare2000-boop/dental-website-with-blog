"""Check a rendered Deeksha Dental Care publish folder offline (Python 3.10+, lxml).

    python path/to/verify_build.py path/to/_site

Checks use the existing clinic contact details, domain, schedule and route inventory
as a regression baseline. Update the constants only for approved changes.
No external requests or file writes. A failed check returns exit code 1.
"""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import parse_qs, unquote, urljoin, urlsplit
import xml.etree.ElementTree as ET

from lxml import html

HOST = "www.deekshadental.com"
ORIGIN = "https://" + HOST
PHONE, EMAIL = "+919376585486", "ddccare2000@gmail.com"
WHATSAPP = PHONE[1:]
SUPERSEDED = ['ads.txt', 'after_scaling.jpeg', 'chatbot.js', 'complete_denture.jpeg', 'dr_rohit_swami.jpeg', 'dr_swati_sad.jpeg', 'extraction.jpeg', 'lingual_side.jpeg', 'rct.mp4', 'scaling.mp4', 'scaling.png', 'scaling_and_splinting.jpg', 'scaling_of_severe_stains.jpeg', 'stains_2.jpeg', 'style.css']
MAP_QUERY = "Deeksha Dental Care Bikaner"
LEGACY = """about blog braces composite contact denture disclaimer extraction
full-mouth-rehabilitation implant-vs-bridge implant index kids-dental oral-hygiene
post-braces-food post-dant-dard post-implant-life post-rct-diet postcore privacy-policy
rct scaling sitemap terms""".split()
HINDI = """about braces composite contact denture extraction full-mouth-rehabilitation
implant index knocked-out-tooth post-dant-dard postcore prices rct scaling treatments""".split()
REQUIRED = ({"/" + name + ".html" for name in LEGACY + ["404", "prices", "treatments", "knocked-out-tooth"]}
            | {"/hi/" + name + ".html" for name in HINDI})
PUBLIC = {"/assets/fonts/OFL-anek.txt", "/assets/fonts/OFL-baloo-2.txt", "/robots.txt", "/CNAME", "/sitemap.xml", "/ads.txt"}
MEDIA = {".css", ".js", ".webp", ".svg", ".jpg", ".jpeg", ".png", ".avif", ".ico",
         ".woff", ".woff2", ".mp4", ".webm", ".vtt", ".webmanifest", ".pdf"}
CSS_URL = re.compile(r"""url\(\s*(['"]?)(.*?)\1\s*\)""", re.I)


def route(path):
    return path[:-10] if path.endswith("/index.html") else path


def expand(path):
    return path + "index.html" if path.endswith("/") else path


def clean(value):
    return " ".join(value.split())


class Review:
    def __init__(self, folder):
        self.folder = folder
        self.files = {"/" + p.relative_to(folder).as_posix(): p for p in folder.rglob("*") if p.is_file()}
        self.pages, self.ids = {}, {}
        self.errors, self.counts = defaultdict(set), Counter()
        self.graph, self.contacts = defaultdict(set), defaultdict(set)
        self.text_seen, self.remote_hosts, self.referenced = {}, set(), set()
        self.digest = hashlib.sha256()

    def check(self, ok, page, reason):
        if not ok:
            self.errors[reason].add(page)

    def read(self, path):
        if path not in self.files:
            self.check(False, path, "Missing required file")
            return ""
        return self.files[path].read_text(encoding="utf-8-sig")

    def inventory(self):
        for item in SUPERSEDED:
            self.check("/" + item not in self.files, item, "Superseded file included in publish folder")
        for key, p in sorted(self.files.items()):
            public = (key in PUBLIC or key.endswith(".html") or p.suffix in MEDIA)
            private = any(part.startswith((".", "_")) or part in {"node_modules", "work", "vendor", "test"}
                          for part in key.split("/"))
            approved = public and not private and not p.is_symlink() and p.resolve().is_relative_to(self.folder)
            self.check(approved, key, "Unexpected or private file")
            if not approved:
                continue
            self.check(p.stat().st_size > 0, key, "Empty file")
            self.digest.update(key.encode() + b"\0" + hashlib.sha256(p.read_bytes()).digest())
            if p.suffix not in {".html", ".js", ".css", ".svg", ".txt", ".xml"}:
                continue
            text = self.read(key)
            self.check(not re.search(r"(?i)-----BEGIN [ A-Z]*PRIVATE KEY-----|github_pat_|ghp_[a-z0-9]{36}|AKIA[A-Z0-9]{16}|sk-proj-[a-z0-9_-]{20,}", text),
                       key, "Possible credential marker (redacted)")
            if p.suffix != ".html":
                continue
            self.check(not re.search(r"^---\s*$|{%[- ]|\{\{\s*(site|page|content|include)\b", text, re.M),
                       key, "Unrendered Jekyll markup")
            self.check("\ufffd" not in text and "<!doctype html>" in text.lower(), key, "Bad encoding or doctype")
            dom = html.document_fromstring(text or "<html></html>")
            self.check("334001" not in text and "28.0166641" not in text and "28.0229" not in text,
                       key, "Old PIN code or unconfirmed map coordinates")
            if key in {"/implant.html", "/hi/implant.html", "/prices.html", "/hi/prices.html"}:
                total_cells = [clean(cell.text_content()) for cell in dom.xpath('//tr[@class="total"]/td')]
                self.check({"₹25,000 – ₹60,000+", "₹60,000 – ₹1,20,000+"} <= set(total_cells),
                           key, "Implant costs should show the usual totals")
            if key in {"/index.html", "/hi/index.html"}:
                self.check(len(dom.xpath('//*[@class="stars"]'))==1 and len(dom.xpath('//blockquote'))==1,
                           key,"Show the Google rating and the testimonial once each")
            self.pages[key] = dom
            ids = Counter(dom.xpath("//@id"))
            self.ids[key] = set(ids)
            for id_, n in ids.items():
                self.check(id_ and n == 1 and not re.search(r"\s", id_), key, f"Invalid or duplicate id #{id_}")
        for key in REQUIRED - self.pages.keys():
            self.check(False, key, "Missing required route")

    def link(self, page, base, raw, purpose):
        raw = raw.strip()
        if not raw:
            self.check(False, page, f"Empty {purpose}")
            return
        if raw.startswith("data:image/") and purpose in {"css", "src"}:
            return
        try:
            url = urlsplit(urljoin(base, raw))
        except ValueError:
            self.check(False, page, "Malformed URL")
            return
        if url.scheme in {"tel", "mailto"}:
            category = "emergency" if raw == "tel:108" else url.scheme
            self.check(raw in {"tel:" + PHONE, "tel:108", "mailto:" + EMAIL}, page, "Unexpected phone or email")
            self.contacts[page].add(category)
            self.counts[category] += 1
            return
        self.check(url.scheme == "https" and url.hostname and not url.username, page,
                   "Insecure, invalid or unsupported URL")
        if url.netloc != HOST:
            host = url.hostname or "(invalid)"
            self.remote_hosts.add(host)
            self.check(host not in {"localhost", "127.0.0.1", "::1", HOST[4:]}, page, "Wrong external host")
            query = parse_qs(url.query)
            if host == "wa.me":
                self.check(url.path == "/" + WHATSAPP, page, "Wrong WhatsApp number")
                if purpose == "anchor":
                    self.check(bool(query.get("text", [""])[0].strip()), page, "Empty WhatsApp message")
                self.contacts[page].add("whatsapp")
                self.counts["whatsapp"] += 1
            if host in {"www.google.com", "maps.google.com"} and url.path.startswith("/maps"):
                kind = "directions" if "/dir" in url.path else "map"
                target = next((query[k][0] for k in ("destination", "query", "q") if k in query), "")
                self.check(target == MAP_QUERY, page, "Unexpected Maps query or location")
                self.contacts[page].add(kind)
                self.counts[kind] += 1
            return
        dest = expand(unquote(url.path or "/"))
        self.referenced.add(dest)
        self.check(dest in self.files, page, f"Missing target {dest}")
        if dest in self.pages:
            self.counts["internal_html"] += 1
            if purpose == "anchor":
                self.graph[page].add(dest)
        else:
            self.counts["local_assets"] += 1
        if url.fragment and dest in self.pages:
            frag = unquote(url.fragment)
            self.counts["fragments"] += 1
            self.check(frag in self.ids[dest], page, f"Missing fragment {dest}#{frag}")

    def links(self, page, dom):
        href = dom.xpath("//base/@href")
        base = urljoin(ORIGIN + route(page), href[0] if href else "")
        for elm in dom.iter():
            if not isinstance(elm.tag, str):
                continue
            for attr in ("href", "src", "poster", "action", "data-map", "formaction", "xlink:href"):
                if attr in elm.attrib:
                    purpose = "anchor" if elm.tag == "a" and attr == "href" else attr
                    self.link(page, base, elm.get(attr), purpose)
            if elm.tag == "a":
                self.check("href" in elm.attrib, page, "Anchor without href")
                if "skip" in elm.get("class", "").split():
                    link = urlsplit(urljoin(base, elm.get("href", "")))
                    self.check(expand(link.path) == page and link.fragment in self.ids[page],
                               page, "Skip link navigates away or misses main content")
            if elm.tag == "video":
                # lxml parses HTML5 void tags like source as nested nodes.
                tracks = elm.xpath('.//track[@kind="captions"]')
                self.check(len(tracks)==2 and {t.get("srclang") for t in tracks}=={"en","hi"}
                           and tracks[0].get("srclang")==("hi" if page.startswith("/hi/") else "en")
                           and elm.get("aria-describedby")=="clip-summary",page,"Missing local video descriptions or captions")
                self.counts["caption_tracks"] += len(tracks)
            if elm.tag == "img":
                self.counts["images"] += 1
                self.check("alt" in elm.attrib and elm.get("src"), page, "Image missing src or alt")
                self.check(elm.get("width") and elm.get("height"), page, "Image missing dimensions")
            if elm.tag == "form" and "data-booking" in elm.attrib:
                self.counts["booking_forms"] += 1
                self.check(not any("emergency" in clean(x.text_content()).lower() or "इमरजेंसी" in x.text_content()
                                   for x in elm.xpath(".//option")) and dom.xpath('//a[@href="contact.html#urgent"]'),
                           page, "Urgent care must not be booked via the appointment form")
                self.check(elm.get("data-whatsapp") == WHATSAPP and
                           elm.get("action") == "https://wa.me/" + WHATSAPP,
                           page, "Booking form does not target the clinic WhatsApp")
            for attr in ("aria-controls", "aria-labelledby", "aria-describedby", "for", "popovertarget"):
                for ref in elm.get(attr, "").split():
                    self.check(ref in self.ids[page], page, f"Missing {attr} reference #{ref}")
            for src in (elm.get("srcset") or elm.get("imagesrcset") or "").split(","):
                if src.strip():
                    self.link(page, base, src.split()[0], "srcset")
            for value in (elm.get("style", ""), elm.get("fill", ""), elm.text if elm.tag == "style" else ""):
                for _, raw in CSS_URL.findall(value or ""):
                    self.link(page, base, raw, "css")
        for key in {"tel", "mailto", "whatsapp", "directions"} - self.contacts[page]:
            self.check(False, page, f"Missing shared {key} contact")

    def metadata(self, page, dom):
        def one(xpath, name):
            vals = dom.xpath(xpath)
            self.check(len(vals) == 1 and clean(vals[0]), page, "Expected one nonempty " + name)
            return clean(vals[0]) if vals else ""

        hi = page.startswith("/hi/")
        self.check(dom.get("lang", "").split("-")[0] == ("hi" if hi else "en"), page, "Wrong page language")
        self.check(len(dom.xpath("//main")) == 1 and len(dom.xpath("//h1")) == 1
                   and clean(dom.xpath("string(//main//h1)")), page, "Missing or duplicate main/H1")
        title = one("//head/title/text()", "title")
        desc = one("//head/meta[@name='description']/@content", "description")
        for field, value in [("title", title), ("description", desc)]:
            first = self.text_seen.setdefault((field, value), page)
            self.check(first == page, page, f"Duplicate {field} with {first}")
        one("//head/meta[@name='viewport']/@content", "viewport")
        one("//head/meta[@name='twitter:card']/@content", "Twitter card")
        expected = ORIGIN + route(page)
        canonical = one("//head/link[@rel='canonical']/@href", "canonical")
        self.check(canonical == expected, page, "Incorrect canonical")
        robots = " ".join(dom.xpath("//head/meta[@name='robots']/@content")).lower()
        self.check(("noindex" in robots or "none" in robots) == (page == "/404.html"), page, "Wrong indexability")
        for key, val in [("title", title), ("description", desc), ("url", expected), ("image", ORIGIN + "/assets/img/share.jpg"),
                         ("image:width", "1200"), ("image:height", "630"), ("image:alt", None), ("type", None), ("site_name", None)]:
            content = one(f"//head/meta[@property='og:{key}']/@content", "og:" + key)
            self.check(val is None or val == content, page, "Wrong og:" + key)
            if key == "image":
                self.link(page, expected, content, "og:image")
        en_path = page[3:] if hi else page
        hi_path = "/hi" + en_path
        alt = dom.xpath("//head/link[@hreflang and @rel='alternate']")
        actual = {a.get("hreflang").lower(): a.get("href") for a in alt}
        expected_alt = {}
        if hi_path in self.pages and en_path in self.pages:
            expected_alt = {"en-in": ORIGIN + route(en_path), "hi": ORIGIN + route(hi_path), "x-default": ORIGIN + route(en_path)}
            self.counts["paired_pages"] += 1
        self.check(len(alt) == len(actual) and actual == expected_alt, page, "Incorrect hreflang set")
        targets = dom.xpath("//a[contains(concat(' ', normalize-space(@class), ' '), ' lang-link ')]/@href")
        if expected_alt:
            self.check(len(targets) == 1 and expand(urlsplit(urljoin(expected, targets[0])).path) == (en_path if hi else hi_path),
                       page, "Wrong language toggle destination")
        elif targets:
            self.check(urlsplit(urljoin(expected, targets[0])).path.startswith("/hi/"), page, "Wrong Hindi fallback")

    def schema(self, page, dom):
        types = set()
        for raw in dom.xpath("//script[@type='application/ld+json']/text()"):
            try:
                doc = json.loads(raw)
                kind = doc["@type"]
                types.add(kind)
                self.counts[kind] += 1
                self.check(doc["@context"] == "https://schema.org", page, "Invalid schema.org context")
                if kind == "Dentist":
                    self.check(doc["url"] == ORIGIN + "/" and doc["telephone"] == PHONE and
                               doc["email"] == EMAIL and doc["name"] == "Deeksha Dental Care",
                               page, "Incorrect Dentist identity")
                    self.link(page, ORIGIN, doc["image"], "schema image")
                    address = doc["address"]
                    self.check((address["streetAddress"], address["addressLocality"], address["addressRegion"],
                                address["postalCode"], address["addressCountry"]) ==
                               ("Near Eid Gah Bari", "Bikaner", "Rajasthan", "334004", "IN")
                               and "geo" not in doc and parse_qs(urlsplit(doc["hasMap"]).query).get("query")==[MAP_QUERY],
                               page, "Incorrect Dentist address")
                    times = doc["openingHoursSpecification"]
                    weekdays = {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"}
                    self.check({(block["opens"], block["closes"]) for block in times} == {("10:00", "14:00"), ("16:00", "19:00")}
                               and all(set(block["dayOfWeek"]) == weekdays for block in times), page, "Wrong Dentist schedule")
                if kind == "BreadcrumbList":
                    crumbs = doc["itemListElement"]
                    self.check(len(crumbs) >= 2, page, "Incomplete breadcrumbs")
                    for i, crumb in enumerate(crumbs, 1):
                        self.check(crumb["position"] == i and crumb["name"].strip() and crumb["@type"] == "ListItem",
                                   page, "Invalid breadcrumb")
                        if i < len(crumbs) or "item" in crumb:
                            self.link(page, ORIGIN, crumb["item"], "breadcrumb")
            except (ValueError, AttributeError, TypeError, KeyError) as error:
                self.check(False, page, f"Invalid JSON-LD ({type(error).__name__})")
        if Path(page).stem in {"index", "contact", "about"}:
            self.check("Dentist" in types, page, "Missing Dentist schema")
        if dom.xpath("//aside//nav[contains(@class, 'toc')]"):
            self.check("BreadcrumbList" in types, page, "Missing breadcrumb schema")

    def search_files(self):
        self.check(self.read("/CNAME").strip() == HOST, "/CNAME", "Domain mismatch")
        robots = {ln.strip().lower() for ln in self.read("/robots.txt").splitlines() if not ln.startswith("#")}
        self.check({"user-agent: *", "allow: /", f"sitemap: {ORIGIN}/sitemap.xml"} <= robots
                   and "disallow: /" not in robots, "/robots.txt", "Check crawl directives")
        try:
            root = ET.fromstring(self.read("/sitemap.xml"))
            ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
            self.check(root.tag == ns + "urlset", "/sitemap.xml", "Invalid sitemap root")
            locs = [n.text or "" for n in root.findall(f"{ns}url/{ns}loc")]
            self.counts["sitemap_urls"] = len(locs)
            urls = {ORIGIN + route(p) for p in self.pages if p != "/404.html"}
            self.check(len(locs) == len(set(locs)), "/sitemap.xml", "Duplicate sitemap URLs")
            for url in set(locs) ^ urls:
                self.check(False, urlsplit(url).path, "Sitemap coverage or host mismatch")
        except ET.ParseError as error:
            self.check(False, "/sitemap.xml", f"Invalid XML ({error})")

    def run(self):
        self.inventory()
        self.search_files()
        for path, dom in self.pages.items():
            self.links(path, dom)
            self.metadata(path, dom)
            self.schema(path, dom)
        for path in self.files:
            if path.endswith(".css"):
                for _, raw in CSS_URL.findall(self.read(path)):
                    self.link(path, ORIGIN + path, raw, "css")
        reached, todo = set(), ["/index.html"]
        while todo:
            here = todo.pop()
            reached.add(here)
            todo.extend(self.graph[here] - reached)
        for path in self.pages.keys() - reached - {"/404.html"}:
            self.check(False, path, "No links from the home-page navigation graph")
        unlinked = sorted(self.files.keys() - self.referenced - self.pages.keys() - PUBLIC)
        if unlinked:
            print("Review files not referenced directly by HTML or CSS:", ", ".join(unlinked))
        print("Build SHA-256 (sorted /path + NUL + binary content digest)", self.digest.hexdigest())
        print(f"{len(self.files)} files, {len(self.pages)} HTML pages, {len(LEGACY)} legacy paths required")
        print(json.dumps(self.counts, sort_keys=True))
        print("External hosts observed, no requests made:", ", ".join(sorted(self.remote_hosts)))
        for reason, paths in sorted(self.errors.items()):
            print(f"FAIL {reason} ({len(paths)}):", ", ".join(sorted(paths)[:8]))
        print("FAIL" if self.errors else "PASS", "offline site checks")
        return int(bool(self.errors))


if __name__ == "__main__":
    sys.stdout.reconfigure(errors="backslashreplace")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Generated Jekyll site (not source)")
    args = parser.parse_args()
    if not args.folder.is_dir() or (args.folder / "_config.yml").exists():
        parser.error("Pass the path to an existing generated Jekyll output directory.")
    raise SystemExit(Review(args.folder.resolve()).run())
