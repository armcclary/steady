"""Rebuild public/releases.html from CHANGELOG.md. Run: python3 tools/build_releases.py"""
import re, html, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
md = (root / "CHANGELOG.md").read_text()
blocks = re.split(r"\n## ", md)[1:]
cards = []
for i, b in enumerate(blocks):
    lines = b.strip().split("\n")
    ver, date = [x.strip() for x in lines[0].split("—")]
    items = [html.escape(l[2:], quote=False) for l in lines[1:] if l.startswith("- ")]
    cur = " current" if i == 0 else ""
    badge = '<span class="rl-cur">Current</span>' if i == 0 else ""
    lis = "".join(f"      <li>{it}</li>\n" for it in items)
    cards.append(f'  <section class="rl-item{cur}">\n    <div class="rl-head"><h2>Version {ver}</h2>{badge}<span class="rl-date">{date}</span></div>\n    <ul>\n{lis}    </ul>\n  </section>')
page = (root / "public" / "releases.html").read_text()
start = page.index('<div class="rl-list">') + len('<div class="rl-list">')
end = page.index("</div>\n<p class=\"tag\">Version numbers")
page = page[:start] + "\n" + "\n".join(cards) + "\n" + page[end:]
(root / "public" / "releases.html").write_text(page)
print("releases.html rebuilt with", len(cards), "versions")

# Keep every static page's footer showing the current version, like the home page.
ver = re.search(r'const VERSION = "([^"]+)"', (root / "public" / "app.js").read_text()).group(1)
n = 0
for f in (root / "public").glob("*.html"):
    t = f.read_text()
    t2 = re.sub(r'(<a href="/releases\.html">Release notes)(?: \(v[^)]*\))?(</a>)', rf'\1 (v{ver})\2', t)
    if t2 != t:
        f.write_text(t2); n += 1
print("footer version set to", ver, "on", n, "pages")
