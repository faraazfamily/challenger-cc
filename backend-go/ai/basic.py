"""The built-in engine: understands common cricket questions by their words (English, Hinglish,
Hindi, Marathi, Arabic, Urdu) and makes a dashboard. Free, no key, no outside service. It is used
when no AI key is set, when the day's limit is used up, and when the AI cannot be reached."""
import re

from spec import clean_widgets

WORDS = {
    "sixes": r"six(es)?\b|chh?akk?[ae]?|छक्क|षटकार|سداسي|چھک",
    "fours": r"four(s)?\b|boundar|chauk|चौक|चौकार|رباعي|چوک",
    "strike": r"strike|स्ट्राइक|स्ट्राईक|ضرب|اسٹرائیک",
    "economy": r"econom|इकॉनमी|इकॉनॉमी|اقتصاد|اکانومی",
    "bowling": r"bowl|wicket|wkt|gend\s?baa?z|गेंदबाज|गेंदबाज़|विकेट|गोलंदाज|بولر|بولنگ|وکٹ|رامي|ويكيت",
    "partner": r"partner|saa?jh?eda|stand\b|साझेदार|भागीदार|شراك|شراکت|پارٹنر",
    "overs": r"\bovers?\b|manhattan|worm|graph|run ?rate|ओवर|षटक|रन रेट|أوفر|جولة|اوور|رن ریٹ",
    "catches": r"catch|field|कैच|झेल|كات|التقاط|کیچ",
    "teams": r"\bteams?\b|jeet|\bwins?\b|\bwon\b|haa?r[ae]?\b|टीम|जीत|संघ|विजय|فريق|فوز|ٹیم|جیت",
    "results": r"result|matches|history|नतीज|मैच|निकाल|सामने|نتائج|مباريات|نتیج|میچ",
    "batting": r"\bruns?\b|\brans?\b|bat(ting|ter|sman|smen)?\b|ball?ebaa?z|scor|रन|बल्लेबाज|बल्लेबाज़|धावा|फलंदाज|ركض|نقاط|رنز|بلے",
}
FULL = r"dash\s?boa?rd|dasbord|report|summary|sab kuch|pura|full|overall|डैशबोर्ड|रिपोर्ट|पूर|डॅशबोर्ड|لوحة|تقرير|ڈیش|رپورٹ"
CAREER = r"career|all match|all time|season|overall|sabhi|sare match|ab tak|कुल|करियर|सभी|कारकीर्द|سيرة|كل المباريات|کیریئر|تمام"


def pick(tables, names, columns):
    for n in names:
        if n in tables and all(c in tables[n]["columns"] for c in columns):
            return n
    return None


def widget(kind, key, table, x="", y=(), **more):
    return {"kind": kind, "title": "", "title_key": key, "table": table, "x": x, "y": list(y), "desc": True, **more}


def players_named(question, tables):
    """Player names (whole, or a first name of three letters or more) that the question mentions."""
    q = " " + re.sub(r"[^\w]+", " ", question.casefold()) + " "
    found = []
    for name in ("batting", "bowling", "players"):
        if name not in tables or "player" not in tables[name]["columns"]:
            continue
        k = tables[name]["columns"].index("player")
        for row in tables[name]["rows"]:
            who = str(row[k])
            words = re.sub(r"[^\w]+", " ", who.casefold()).split()
            if who not in found and words and (f" {' '.join(words)} " in q or (len(words[0]) > 2 and f" {words[0]} " in q)):
                found.append(who)
    return found[:4]


def answer(question, tables):
    q = question.casefold()
    career = bool(re.search(CAREER, q))
    # one row per player per match (the website): career numbers come first, and the best of each player is shown
    per_match = any("date" in tables[n]["columns"] for n in ("batting", "bowling") if n in tables)
    career = career or per_match
    bat = ["players", "batting"] if career else ["batting", "players"]
    bowl = ["players", "bowling"] if career else ["bowling", "players"]
    n = re.search(r"\b([1-9]|1\d|20)\b", q)
    limit = int(n.group(1)) if n and not re.search(r"over|innings", q) else 5
    names = players_named(question, tables)
    who = [{"col": "player", "op": "in", "value": "|".join(names)}] if names else []
    topics = [t for t, words in WORDS.items() if re.search(words, q)]
    full = bool(re.search(FULL, q))
    out = []

    def top(key, wanted, column, least=False, need=None):
        name = pick(tables, wanted, ["player", column])
        if name:
            where = list(who)
            if need and need[0] in tables[name]["columns"] and not who:
                where.append({"col": need[0], "op": "ge", "value": str(need[1])})
            out.append(widget("bar", key, name, "player", [column], sort=column, desc=not least, limit=limit, where=where,
                              agg=("min" if least else "max") if "date" in tables[name]["columns"] else "none"))

    def big(key, wanted, column, agg):
        name = pick(tables, wanted, [column])
        if name:
            x = "player" if "player" in tables[name]["columns"] and agg == "max" else ""
            out.append(widget("stat", key, name, x, [column], agg=agg, where=who))

    def flow():
        if "overs" in tables:
            out.append(widget("line", "run_flow", "overs", "over", ["total"], split="innings", sort="over", desc=False, limit=120))
            out.append(widget("bar", "over_runs", "overs", "over", ["runs"], split="innings", sort="over", desc=False, limit=120))

    def partners():
        if "partnerships" in tables:
            out.append(widget("bar", "partnerships", "partnerships", "pair", ["runs"], sort="runs", limit=limit))

    def wins():
        if "teams" in tables:
            out.append(widget("bar", "team_wins", "teams", "team", ["won", "lost"], sort="won", limit=10))

    def results():
        if "matches" in tables:
            out.append(widget("table", "results", "matches", "", [], limit=10))

    if topics and not full:
        for t in topics:
            if t == "sixes": top("sixes", bat, "sixes")
            elif t == "fours": top("fours", bat, "fours")
            elif t == "strike": top("strike_rate", bat, "strike_rate", need=("balls", 6))
            elif t == "economy": top("economy", bowl, "economy", least=True)
            elif t == "bowling":
                top("top_wickets", bowl, "wickets")
                if "bowling" in tables and not career:
                    out.append(widget("table", "bowling_card", "bowling", "", ["player", "overs", "maidens", "runs", "wickets", "economy"], sort="wickets", where=who))
            elif t == "partner": partners()
            elif t == "overs": flow()
            elif t == "catches": top("catches", ["players"], "catches")
            elif t == "teams": wins()
            elif t == "results": results()
            elif t == "batting":
                top("top_runs", bat, "runs")
                if "batting" in tables and not career:
                    out.append(widget("table", "batting_card", "batting", "", ["player", "runs", "balls", "fours", "sixes", "strike_rate"], sort="runs", limit=11, where=who))
    elif names:
        big("total_runs", bat, "runs", "sum")
        big("total_wickets", bowl, "wickets", "sum")
        big("total_sixes", bat, "sixes", "sum")
        top("top_runs", bat, "runs")
        top("strike_rate", bat, "strike_rate")
        top("top_wickets", bowl, "wickets")
    else:
        big("best_score", ["batting"] if "batting" in tables else ["players"], "runs", "max")
        big("total_sixes", bat, "sixes", "sum")
        big("total_wickets", bowl, "wickets", "sum")
        flow()
        top("top_runs", bat, "runs")
        top("top_wickets", bowl, "wickets")
        partners()
        if not {"overs"} & set(tables):
            wins()
            results()
    widgets = clean_widgets(out, tables)
    return {"answer": "", "title": "", "widgets": widgets, "mode": "basic", "understood": bool(widgets) and bool(topics or full or names)}
