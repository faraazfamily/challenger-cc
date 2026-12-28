"""The club's public numbers as tables, for questions asked on the website. Read from the club's
own public API (the Go server next door), so nothing private can reach an answer."""
import json
import os
import threading
import time
import urllib.request

API = os.environ.get("AI_CLUB_API") or "http://127.0.0.1:5000"
FRESH = 120
MATCHES = 15  # scorecards read, newest first

_lock = threading.Lock()
_kept, _at = None, 0.0


def get(path):
    with urllib.request.urlopen(API + path, timeout=15) as res:
        return json.load(res)


def rate(runs, balls):
    return round(runs * 100 / balls, 1) if balls else None


def balls_of(overs):
    """8.5 overs is 8 overs and 5 balls."""
    whole = int(overs)
    return whole * 6 + round((float(overs) - whole) * 10)


def build(players, matches, cards):
    columns = ["player", "role", "matches", "runs", "highest", "sixes", "wickets", "best_wickets", "rating"]
    rows = []
    for p in players:
        t = p.get("totals") or {}
        r = p.get("rating") or {}
        rows.append([p["name"], p.get("role") or "", t.get("matches", 0), t.get("runs", 0), t.get("highest", 0), t.get("sixes", 0),
                     t.get("wickets", 0), t.get("best_wickets", 0), r.get("overall") if r.get("rated") else None])
    tables = {"players": {"columns": columns, "rows": rows}}
    tables["matches"] = {
        "columns": ["date", "opponent", "result", "our_score", "their_score", "tournament"],
        "rows": [[m.get("match_date"), m.get("opponent") or "", m.get("result") or "", m.get("our_score") or "", m.get("opponent_score") or "", m.get("tournament_name") or ""] for m in matches],
    }
    batting, bowling = [], []
    for m in cards:
        for b in m.get("batting") or []:
            batting.append([m.get("match_date"), m.get("opponent") or "", b["player_name"], b["runs"], b["balls_faced"], b["fours"], b["sixes"], rate(b["runs"], b["balls_faced"])])
        for b in m.get("bowling") or []:
            balls = balls_of(b["overs"])
            bowling.append([m.get("match_date"), m.get("opponent") or "", b["player_name"], str(b["overs"]), b["maidens"], b["runs_conceded"], b["wickets"],
                            round(b["runs_conceded"] * 6 / balls, 2) if balls else None])
    tables["batting"] = {"columns": ["date", "opponent", "player", "runs", "balls", "fours", "sixes", "strike_rate"], "rows": batting[:200]}
    tables["bowling"] = {"columns": ["date", "opponent", "player", "overs", "maidens", "runs", "wickets", "economy"], "rows": bowling[:200]}
    return {k: v for k, v in tables.items() if v["rows"]}


def tables():
    global _kept, _at
    with _lock:
        if _kept is not None and time.time() - _at < FRESH:
            return _kept
        players, matches = get("/api/players"), get("/api/matches")
        cards = []
        for m in matches[:MATCHES]:
            try:
                cards.append(get(f"/api/matches/{int(m['id'])}"))
            except Exception:
                continue
        _kept, _at = build(players, matches, cards), time.time()
        return _kept


def last_match(tables):
    """The newest match as tables of its own, for "write a match report" on the website."""
    m = tables.get("matches")
    if not m:
        return None
    row = dict(zip(m["columns"], m["rows"][0]))
    only = {}
    for name in ("batting", "bowling"):
        t = tables.get(name)
        if t:
            rows = [r for r in t["rows"] if r[0] == row["date"] and r[1] == row["opponent"]]
            if rows:
                only[name] = {"columns": t["columns"], "rows": rows}
    return {"row": row, "tables": only, "where": [{"col": "date", "op": "eq", "value": str(row["date"])}, {"col": "opponent", "op": "eq", "value": row["opponent"]}]}
