"""Temporary, for the 0.2 QA round: invented meetings written straight into a fresh data folder.
python seed.py <data folder>. The app must be closed."""
import sys
from datetime import datetime, timedelta
from pathlib import Path

from meetingnotes import store
from meetingnotes.db.connection import connect
from meetingnotes.models import Segment

data = Path(sys.argv[1])
data.mkdir(parents=True, exist_ok=True)
conn = connect(data / "meetingnotes.db")
if hasattr(store, "seed_templates"):
    store.seed_templates(conn)
space = conn.execute("SELECT key FROM spaces LIMIT 1").fetchone()[0]
now = datetime.now().astimezone().replace(minute=0, second=0, microsecond=0)
tags = [store.create_tag(conn, n) for n in
        ("Release", "Bakery", "Hiring", "Weekly", "Customers", "Design", "Budget",
         "A tag with quite a long name that has to be cut somewhere", "Ærlig", "Ops")]


def meeting(title, days, hour, labels, names, summary, tag_ids=(), minutes=42):
    start = (now - timedelta(days=days)).replace(hour=hour)
    m = store.create_meeting(conn, title=title, space=space, engine="ollama", started_at=start.isoformat())
    segments = [Segment(i * 9000, i * 9000 + 8000,
                        f"{label} says line {i}: the oven for the Bergen shop is late, and we agreed on the next step.",
                        "mic" if label == "me" else "system", label)
                for i, label in enumerate(labels * 6)]
    store.replace_segments(conn, m.id, segments)
    for label, name in names.items():
        store.rename_speaker(conn, m.id, label, name)
    store.add_summary(conn, m.id, engine="ollama", model="invented", template_id=None, body_markdown=summary)
    store.update_meeting(conn, m.id, status="done", ended_at=(start + timedelta(minutes=minutes)).isoformat(),
                         duration_ms=minutes * 60000)
    for t in tag_ids:
        store.add_meeting_tag(conn, m.id, tags[t].id)
    return m.id


def body(items, extra=""):
    lines = "\n".join(f"- {i}" for i in items)
    return f"""## Summary
The Bergen shop opens in January. **Speaker 1** and me go through the oven delivery.

## Decisions
- Open on 12 January.
- Buy the second oven from the Voss supplier.
{extra}
## Action items
{lines}
"""


meeting("Bakery opening plan", 0, 9, ["me", "Speaker 1", "Speaker 2"], {"me": "Signe Testesen", "Speaker 1": "Kari Nordmann"},
        body(["Call the oven supplier - Kari Nordmann - Friday", "Order flour - me - 2027-01-04",
              "Print the menus - Speaker 2 - not stated", "Book the electrician - not stated - not stated"]), (0, 1, 7))
meeting("Design review", 0, 11, ["me", "Speaker 1"], {"Speaker 1": "Ola Hansen"},
        body(["Send the new logo - Ola Hansen - 2026-12-01", "Check the contrast - me - 2026-12-23"]), (5,))
meeting("A meeting with an extremely long title that goes on about the budget, the opening and Donaudampfschifffahrtsgesellschaft 🥐",
        1, 13, ["me", "Speaker 1", "Speaker 2", "Speaker 3"], {}, body(["Pay the deposit - Speaker 1 - Monday", "Find a name - Speaker 3 - not stated"]),
        (0, 1, 2, 3, 4, 5, 6))
meeting("Weekly sync", 2, 10, ["me", "Speaker 1"], {"Speaker 1": "Åse Øvrebø"},
        body(["Update the board - Åse Øvrebø - 2027-02-01", "Write the notes - me - not stated"]), (3,))
for week in range(1, 9):
    meeting("Weekly sync", 2 + 7 * week, 10, ["me", "Speaker 1"], {"Speaker 1": f"Person {week}"},
            body([f"Follow up number {week} - Person {week} - not stated"]), (3, week % 10))
conn.close()
print("seeded")
