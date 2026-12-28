"""What an AI answer may contain, and the checks on everything that comes in or goes out.

A dashboard is a list of widgets. A widget never carries numbers: it names a table, columns,
filters and a sort order, and the app works the numbers out from its own data (aiboard.js). So a
chart cannot show a score the AI made up, and a saved dashboard follows the match ball by ball.
"""

KINDS = ("stat", "bar", "line", "table")
AGGS = ("none", "sum", "avg", "max", "min", "count")
OPS = ("eq", "ne", "gt", "ge", "lt", "le", "contains", "in")
LANGS = ("en", "hi", "mr", "ar", "ur")

MAX_TABLES, MAX_COLUMNS, MAX_ROWS, MAX_CELL = 12, 24, 200, 80
MAX_FACTS, MAX_FACT, MAX_QUESTION, MAX_ANSWER, MAX_TITLE = 40, 240, 500, 4000, 90
MAX_WIDGETS = 8


def clip(value, size):
    text = "".join(c if c.isprintable() else " " for c in str(value if value is not None else ""))
    return " ".join(text.split())[:size]


def clean_tables(raw):
    """Keeps only well-formed tables of plain values. Raises ValueError on anything else."""
    if not isinstance(raw, dict) or len(raw) > MAX_TABLES:
        raise ValueError("tables")
    out = {}
    for name, table in raw.items():
        if not isinstance(name, str) or not name.isidentifier() or len(name) > 30 or not isinstance(table, dict):
            raise ValueError("table name")
        columns, rows = table.get("columns"), table.get("rows")
        if not isinstance(columns, list) or not isinstance(rows, list) or not 0 < len(columns) <= MAX_COLUMNS:
            raise ValueError("table shape")
        if not all(isinstance(c, str) and c.isidentifier() and len(c) <= 30 for c in columns):
            raise ValueError("column name")
        clean = []
        for row in rows[:MAX_ROWS]:
            if not isinstance(row, list) or len(row) != len(columns):
                raise ValueError("row")
            clean.append([v if v is None or (isinstance(v, (int, float)) and not isinstance(v, bool)) else clip(v, MAX_CELL) for v in row])
        if clean:
            out[name] = {"columns": columns, "rows": clean}
    return out


def is_number_column(table, column):
    k = table["columns"].index(column)
    values = [r[k] for r in table["rows"] if r[k] is not None]
    return bool(values) and all(isinstance(v, (int, float)) for v in values)


def clean_widget(w, tables):
    """The widget with only known fields, or None when it cannot be drawn from these tables."""
    if not isinstance(w, dict) or w.get("kind") not in KINDS or w.get("table") not in tables:
        return None
    table = tables[w["table"]]
    known = table["columns"]
    kind = w["kind"]
    x = w.get("x") if w.get("x") in known else ""
    y = [c for c in dict.fromkeys(w.get("y") or []) if c in known]
    agg = w.get("agg") if w.get("agg") in AGGS else "none"
    if kind != "table" and agg != "count":
        y = [c for c in y if is_number_column(table, c)]
    if kind in ("bar", "line"):
        if not x or not y:
            return None
        y = y[:3]
    elif kind == "stat":
        if not y and agg != "count":
            return None
        y = y[:1]
    elif not y:
        y = [c for c in known if c != x]
    where = []
    for f in (w.get("where") or [])[:5]:
        if not isinstance(f, dict) or f.get("col") not in known or f.get("op") not in OPS:
            return None  # a chart without its filter would show something else than its title says
        where.append({"col": f["col"], "op": f["op"], "value": clip(f.get("value"), 300)})
    split = w.get("split") if kind in ("bar", "line") and w.get("split") in known else ""
    limit = w.get("limit")
    limit = limit if isinstance(limit, int) and not isinstance(limit, bool) and limit > 0 else 10
    out = {
        "kind": kind, "title": clip(w.get("title"), MAX_TITLE), "table": w["table"], "x": x, "y": y[:10], "split": split,
        "where": where, "sort": w.get("sort") if w.get("sort") in known else "", "desc": bool(w.get("desc")),
        "limit": min(limit, 120 if kind == "line" or split else 30), "agg": agg,
    }
    if w.get("title_key"):
        out["title_key"] = clip(w["title_key"], 40)
    return out


def clean_widgets(raw, tables):
    good = [clean_widget(w, tables) for w in (raw if isinstance(raw, list) else [])]
    return [w for w in good if w][:MAX_WIDGETS]
