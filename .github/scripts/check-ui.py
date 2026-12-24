"""Check static markup before bundling the shared WebViews."""
from html.parser import HTMLParser
from pathlib import Path


class Markup(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.ids, self.refs, self.controls, self.labels = set(), set(), set(), set()
        self.in_label = False
        self.feed(page.read_text(encoding="utf-8"))
        self.close()
        if missing := (self.refs - self.ids) | (self.controls - self.labels):
            raise ValueError(f"{page}: missing label or target: {missing}")

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        name = attrs.get("id")
        if name:
            if name in self.ids:
                raise ValueError(f"duplicate id: {name}")
            self.ids.add(name)
        if tag == "label":
            self.in_label = True
            if "for" in attrs:
                self.labels.add(attrs["for"])
        for attr in ("for", "aria-labelledby", "aria-describedby", "aria-controls"):
            self.refs.update(attrs.get(attr, "").split())
        if tag in ("input", "select", "textarea") and "hidden" not in attrs:
            if not (self.in_label or attrs.get("aria-label") or attrs.get("aria-labelledby")):
                self.controls.add(name)
        if tag == "dialog" and not (attrs.get("aria-label") or attrs.get("aria-labelledby")):
            raise ValueError(f"unnamed dialog: {name}")

    def handle_endtag(self, tag):
        if tag == "label":
            self.in_label = False


for page in ("web/index.html", "web/popup.html"):
    Markup(Path(page))
