"""Manually refresh the local TS palette snapshot; never run during build."""
import argparse
import hashlib
import re
from pathlib import Path
from urllib.request import urlopen

ORIGIN = "https://rating.chgk.info"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--facelift", help="Name of the facelift-next.*.css asset loaded by TS")
    facelift = parser.parse_args().facelift
    if facelift:
        if not re.fullmatch(r"facelift-next\.[\da-f]+\.css", facelift):
            parser.error("Expected facelift-next.<hash>.css")
        asset = "/build/" + facelift
    else:
        html = urlopen(ORIGIN + "/", timeout=30).read().decode()
        asset = re.search(r'href="(/build/app\.[^" ]+\.css)"', html).group(1)
    url = ORIGIN + asset
    raw = urlopen(url, timeout=30).read()
    css = raw.decode()
    blocks = []
    for selector, body in re.findall(r"([^{}]+)\{([^{}]+)\}", css):
        if facelift and not selector.startswith(":root[data-site-theme="):
            continue
        if selector.startswith(":root") and ("--bg-page:" in body or (not facelift and "--font-sans:" in body)):
            blocks.append(selector + " {\n  " + re.sub(r";(?=--|color-scheme:)", ";\n  ", body) + "\n}")
    if len(blocks) != (16 if facelift else 17):
        raise ValueError("Expected 16 palettes; inspect upstream CSS")
    filename = "themes-facelift.css" if facelift else "themes.css"
    args = f" --facelift {facelift}" if facelift else ""
    header = f"/* TS palette snapshot: {url}\n   SHA256 of full CSS: {hashlib.sha256(raw).hexdigest()}\n   Refresh: python tools/import-ts-themes.py{args} then python tools/generate-themes.py */"
    Path(__file__).resolve().parents[1].joinpath(filename).write_text(header + "\n\n" + "\n\n".join(blocks) + "\n", encoding="utf-8")
    print(url)

if __name__ == "__main__":
    main()
