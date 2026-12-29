"""Which widgets go with what was understood. Numbers are never written here: see spec.py."""


def has(tables, name, *columns):
    return name in tables and all(c in tables[name]["columns"] for c in columns)


def pick(tables, names, *columns):
    return next((n for n in names if has(tables, n, *columns)), None)


def widget(kind, key, table, x="", y=(), **more):
    return {"kind": kind, "title": "", "title_key": key, "table": table, "x": x, "y": list(y), "desc": True, **more}


# topic: (title, columns to rank by, least first)
RANKED = {
    "runs": ("top_runs", "runs", False), "sixes": ("sixes", "sixes", False), "fours": ("fours", "fours", False), "strike": ("strike_rate", "strike_rate", False),
    "wickets": ("top_wickets", "wickets", False), "economy": ("economy", "economy", True), "catches": ("catches", "catches", False),
}
MIN_BALLS = 6  # a strike rate off two balls says nothing


def order(tables, topic, career):
    """The tables to look in: this match first, unless careers are asked for (or it is the website)."""
    match = "bowling" if topic in ("wickets", "economy") else "batting"
    website = any(has(tables, n, "date") for n in ("batting", "bowling"))
    return ["players", match] if career or website else [match, "players"]


def ranked(tables, topic, career=False, limit=5, where=()):
    key, column, least = RANKED[topic]
    name = pick(tables, order(tables, topic, career), "player", column)
    if not name:
        return None
    where = list(where)
    if topic == "strike" and has(tables, name, "balls") and not any(f["col"] == "player" for f in where):
        where.append({"col": "balls", "op": "ge", "value": str(MIN_BALLS)})
    agg = ("min" if least else "max") if has(tables, name, "date") else "none"
    return widget("bar", key, name, "player", [column], sort=column, desc=not least, limit=limit, where=where, agg=agg)


def stat(tables, key, names, column, agg, where=()):
    name = pick(tables, names, column)
    return name and widget("stat", key, name, "player" if agg == "max" and has(tables, name, "player") else "", [column], agg=agg, where=list(where))


def flow(tables):
    if not has(tables, "overs"):
        return []
    same = {"split": "innings", "sort": "over", "desc": False, "limit": 120}
    return [widget("line", "run_flow", "overs", "over", ["total"], **same), widget("bar", "over_runs", "overs", "over", ["runs"], **same)]


def partners(tables, limit=5):
    return [widget("bar", "partnerships", "partnerships", "pair", ["runs"], sort="runs", limit=limit)] if has(tables, "partnerships") else []


def wins(tables):
    return [widget("bar", "team_wins", "teams", "team", ["won", "lost"], sort="won", limit=10)] if has(tables, "teams") else []


def results(tables, limit=10):
    return [widget("table", "results", "matches", limit=limit)] if has(tables, "matches") else []


def make(meant, tables, one_match):
    """one_match: filters that keep one match (the website's report), or []."""
    intent, career, limit = meant["intent"], meant["career"], meant["limit"]
    who = [{"col": "player", "op": "in", "value": "|".join(meant["names"])}] if meant["names"] else []
    if intent == "topic":
        out = []
        for t in meant["topics"]:
            if t in RANKED:
                out.append(ranked(tables, t, career, limit, who))
                if t == "wickets" and has(tables, "bowling", "innings") and not career:
                    out.append(widget("table", "bowling_card", "bowling", "", ["player", "overs", "maidens", "runs", "wickets", "economy"], sort="wickets", where=who))
                if t == "runs" and has(tables, "batting", "innings") and not career:
                    out.append(widget("table", "batting_card", "batting", "", ["player", "runs", "balls", "fours", "sixes", "strike_rate"], sort="runs", limit=11, where=who))
            elif t == "partner":
                out += partners(tables, limit)
            elif t == "overs":
                out += flow(tables)
            elif t == "teams":
                out += wins(tables) or results(tables)
            elif t == "results":
                out += results(tables)
        return out
    if intent == "player":
        first = order(tables, "runs", career)
        return [stat(tables, "total_runs", first, "runs", "sum", who), stat(tables, "total_wickets", order(tables, "wickets", career), "wickets", "sum", who),
                stat(tables, "total_sixes", first, "sixes", "sum", who)]
    if intent == "compare":
        return [ranked(tables, t, career, 4, who) for t in ("runs", "wickets", "strike", "sixes")]
    if intent == "report":
        if one_match:
            return [widget("bar", "top_runs", "batting", "player", ["runs"], sort="runs", limit=5, where=one_match),
                    widget("bar", "top_wickets", "bowling", "player", ["wickets"], sort="wickets", limit=5, where=one_match)]
        return flow(tables)[:1] + [ranked(tables, "runs"), ranked(tables, "wickets")]
    if intent in ("predict", "score"):
        return flow(tables)[:1]
    if intent == "tips":
        return [ranked(tables, "economy")]
    if intent == "best":
        return [ranked(tables, "runs", career, 3), ranked(tables, "wickets", career, 3)]
    if intent == "dashboard":
        bat, bowl = order(tables, "runs", career), order(tables, "wickets", career)
        out = [stat(tables, "best_score", ["players"], "highest", "max") if career or "batting" not in tables else stat(tables, "best_score", ["batting"], "runs", "max"), stat(tables, "total_sixes", bat, "sixes", "sum"), stat(tables, "total_wickets", bowl, "wickets", "sum")]
        if not career:
            out += flow(tables)
        out += [ranked(tables, "runs", career), ranked(tables, "wickets", career)]
        if career or not has(tables, "overs"):
            return out + wins(tables) + results(tables)
        return out + partners(tables)
    return []  # caption, hello, rule, and a question that was not understood
