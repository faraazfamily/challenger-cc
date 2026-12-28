"""Writing the answer, in the language of the question, from sentences in brain.json and the numbers
in the tables. Nothing is made up: a sentence whose numbers are missing is left out."""
import math

import boards
from nlu import BRAIN

PHRASES = BRAIN["phrases"]


def rows(tables, name):
    t = tables.get(name)
    return [dict(zip(t["columns"], r)) for r in t["rows"]] if t else []


def show(v):
    """40.0 is 40, 7.456 is 7.46."""
    if isinstance(v, float):
        v = math.floor(v * 100 + 0.5) / 100
        return str(int(v)) if v == int(v) else str(v)
    return str(v)


def number(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0


def points(b):
    """Our own simple points: runs, a bonus for boundaries, 20 for a wicket."""
    return number(b.get("runs")) + number(b.get("fours")) + 2 * number(b.get("sixes"))


class Writer:
    def __init__(self, lang, tables, info, last=None):
        self.p, self.tables, self.info, self.last = PHRASES[lang], tables, info, last
        self.stop = {"hi": "।", "ur": "۔"}.get(lang, ".")
        self.comma = "، " if lang in ("ar", "ur") else ", "

    def say(self, key, **values):
        out = self.p[key]
        for name, v in values.items():
            out = out.replace("{" + name + "}", show(v))
        return out

    # ---- pieces

    def ranking(self, topic, career, limit, names):
        w = boards.ranked(self.tables, topic, career)
        if not w:
            return []
        column, least = boards.RANKED[topic][1:]
        best = {}
        for r in rows(self.tables, w["table"]):
            v = r.get(column)
            if not isinstance(v, (int, float)) or (names and r["player"] not in names):
                continue
            if topic == "strike" and not names and number(r.get("balls", 99)) < boards.MIN_BALLS:
                continue
            if r["player"] not in best or (v < best[r["player"]] if least else v > best[r["player"]]):
                best[r["player"]] = v
        return sorted(best.items(), key=lambda x: x[1] if least else -x[1])[:limit]

    def top(self, topic, career, limit, names):
        ranks = self.ranking(topic, career, limit, names)
        if not ranks:
            return []
        title = self.p["n_" + topic]
        if ranks[0][1] == 0 and topic not in ("economy", "strike"):
            return [f"{title}: {self.p['nobody']}"]
        first = [n for n, v in ranks if v == ranks[0][1]]
        rest = [f"{n} {show(v)}" for n, v in ranks[len(first):] if v or topic == "economy"][:4]
        line = f"{title}: {self.comma.join(first)} ({show(ranks[0][1])}){self.stop}"
        return [line + (" " + self.say("next", list=self.comma.join(rest)) if rest else "")]

    def best_bat(self, tables, label=None):
        bat = [b for b in rows(tables, "batting") if label is None or b.get("innings") == label]
        b = max(bat, key=lambda x: (number(x["runs"]), -number(x["balls"])), default=None)
        return [self.say("batting", name=b["player"], runs=b["runs"], balls=b["balls"], fours=b["fours"], sixes=b["sixes"])] if b and number(b["runs"]) else []

    def best_bowl(self, tables, label=None):
        bowl = [b for b in rows(tables, "bowling") if label is None or b.get("innings") == label]
        b = max(bowl, key=lambda x: (number(x["wickets"]), -number(x["runs"])), default=None)
        return [self.say("bowling", name=b["player"], wkts=b["wickets"], runs=b["runs"], overs=b["overs"])] if b and number(b["wickets"]) else []

    def pair(self):
        p = max(rows(self.tables, "partnerships"), key=lambda x: number(x["runs"]), default=None)
        return [self.say("pair", pair=p["pair"], runs=p["runs"], balls=p["balls"])] if p and number(p["runs"]) else []

    def big_over(self):
        o = max(rows(self.tables, "overs"), key=lambda x: number(x["runs"]), default=None)
        return [self.say("over", no=o["over"], team=o["innings"], runs=o["runs"], bowler=o.get("bowler") or "-")] if o and number(o["runs"]) else []

    def scores(self):
        i = self.info
        return [self.say("innings", team=n["label"], runs=n["runs"], wkts=n["wkts"], overs=n["overs"]) for n in i["innings"]] if i else []

    def outcome(self):
        """The result, or what is needed now."""
        i = self.info
        if not i:
            return []
        r = i["result"]
        if r:
            if r["note"]:
                return [r["note"]]
            if r["type"] == "win" and r["winner"] is not None:
                return [self.say("win_" + r["by"] if r["by"] in ("runs", "wickets", "innings") else "win", team=i["teams"][r["winner"]], n=r["n"])]
            return [self.say(r["type"] if r["type"] in ("tie", "draw") else "noresult")]
        if i["need"] and i["innings"]:
            team = i["teams"][i["innings"][-1]["team"]]
            return [self.say("need", team=team, n=i["need"], b=i["balls_left"]) if i["balls_left"] else self.say("need_runs", team=team, n=i["need"])]
        return []

    def star(self, tables, key):
        """The best of all: batting and bowling points together."""
        total, why = {}, {}
        bat, bowl = rows(tables, "batting"), rows(tables, "bowling")
        if key == "star_all" and boards.has(tables, "players", "runs", "wickets"):
            bat = bowl = rows(tables, "players")
        for b in bat:
            total[b["player"]] = total.get(b["player"], 0) + points(b)
            why.setdefault(b["player"], [0, 0])[0] += number(b["runs"])
        for b in bowl:
            total[b["player"]] = total.get(b["player"], 0) + 20 * number(b["wickets"])
            why.setdefault(b["player"], [0, 0])[1] += number(b["wickets"])
        if not total or max(total.values()) <= 0:
            return None
        name = max(total, key=total.get)
        parts = [f"{show(v)} {self.p[w]}" for v, w in zip(why[name], ("w_runs", "w_wickets")) if v]
        return name, self.comma.join(parts)

    def last_line(self):
        """The newest match in the list of results."""
        m = rows(self.tables, "matches")
        if not m:
            return []
        r = m[0]
        if "opponent" in r:
            return [self.say("last", date=r["date"], a="The Challengers", sa=r["our_score"] or "-", b=r["opponent"], sb=r["their_score"] or "-", result=self.club_result(r))]
        return [self.say("last", date=r["date"], a=r["team1"], sa=r["score1"] or "-", b=r["team2"], sb=r["score2"] or "-", result=r["result"])]

    def club_result(self, r):
        kind = str(r["result"]).casefold()
        if kind == "won":
            return self.say("win", team="The Challengers")
        if kind == "lost":
            return self.say("win", team=r["opponent"])
        return self.say({"tie": "tie", "tied": "tie", "draw": "draw", "drawn": "draw"}.get(kind, "noresult"))

    # ---- whole answers

    def report(self):
        i = self.info
        if not i:
            if not self.last:
                return self.last_line()
            t = self.last["tables"]
            star = self.star(t, "star")
            return self.last_line() + self.best_bat(t) + self.best_bowl(t) + ([self.say("star", name=star[0], why=star[1])] if star else [])
        out = []
        if i["toss"]:
            out.append(self.say("toss_bat" if i["toss"]["bat"] else "toss_bowl", team=i["teams"][i["toss"]["winner"]]))
        for n, line in zip(i["innings"], self.scores()):
            out.append(" ".join([line] + self.best_bat(self.tables, n["label"]) + self.best_bowl(self.tables, n["label"])))
        out += self.pair() + self.big_over() + self.outcome()
        star = self.star(self.tables, "star")
        if star:
            out.append(self.say("star", name=star[0], why=star[1]))
        return out

    def caption(self):
        i = self.info
        if i:
            head, tables = [f"🏏 {i['teams'][0]} vs {i['teams'][1]}"], self.tables
            head += [f"{n['label']} {n['runs']}/{n['wkts']} ({n['overs']})" for n in i["innings"]]
            end = self.outcome()
        elif self.last:
            r, tables = self.last["row"], self.last["tables"]
            head = [f"🏏 The Challengers vs {r['opponent']}", f"The Challengers {r['our_score'] or '-'}", f"{r['opponent']} {r['their_score'] or '-'}"]
            end = [self.club_result(r)]
        else:
            return self.last_line()
        star = self.star(tables, "star")
        return head + [f"{'🎯' if i and not i['result'] else '🏆'} {x}" for x in end] + ([f"⭐ {star[0]}: {star[1]}"] if star else []) + ["#Cricket"]

    def rates(self):
        """(needed, now) runs an over in a chase, or None."""
        i = self.info
        if not i or i["result"] or not i["need"] or not i["balls_left"]:
            return None
        now = i["innings"][-1]
        return i["need"] * i["bpo"] / i["balls_left"], (now["runs"] * i["bpo"] / now["balls"] if now["balls"] else 0)

    def predict(self):
        i = self.info
        if not i:
            return [self.say("no_live")]
        if i["result"]:
            return self.outcome()
        if not i["innings"]:
            return [self.say("too_early")]
        now = i["innings"][-1]
        rates = self.rates()
        out = []
        if i["win"]:
            out.append(self.say("chance", a=i["teams"][now["team"]], pa=i["win"]["chasing"], b=i["teams"][1 - now["team"]], pb=i["win"]["defending"]))
        out += self.outcome()
        if rates:
            out.append(self.say("rates", r=rates[0], c=rates[1]))
        elif not i["need"] and i["overs"] and now["balls"] >= i["bpo"]:
            # wickets lost slow a side down: a tenth less of the rest for every three gone
            left = max(0, i["overs"] * i["bpo"] - now["balls"])
            more = left * now["runs"] / now["balls"] * (1 - 0.1 * (now["wkts"] // 3))
            out.append(self.say("projected", team=i["teams"][now["team"]], n=math.floor(now["runs"] + more + 0.5)))
        return out or [self.say("too_early")]

    def tips(self):
        i = self.info
        if not i:
            return [self.say("no_live")]
        if i["result"]:
            return self.outcome()
        out = [self.say("tips")]
        rates = self.rates()
        if rates:
            out.append("- " + self.say("rates", r=rates[0], c=rates[1]) + " " + self.say("t_attack" if rates[0] > rates[1] else "t_calm"))
        label = i["innings"][-1]["label"] if i["innings"] else ""
        bowl = sorted((b for b in rows(self.tables, "bowling") if b.get("innings") == label and isinstance(b["economy"], (int, float))), key=lambda b: b["economy"])
        if len(bowl) > 1:
            out.append("- " + self.say("t_bowler", name=bowl[0]["player"], e=bowl[0]["economy"]))
            out.append("- " + self.say("t_target", name=bowl[-1]["player"], e=bowl[-1]["economy"]))
        return out + ["- " + self.say("t_extras")]

    def player(self, name):
        out = []
        per_match = boards.has(self.tables, "batting", "date")
        if not per_match:
            bat = [b for b in rows(self.tables, "batting") if b["player"] == name]
            bowl = [b for b in rows(self.tables, "bowling") if b["player"] == name]
            if bat:
                out.append(self.say("p_bat", name=name, **{k: sum(number(b[k]) for b in bat) for k in ("runs", "balls", "fours", "sixes")}))
            if bowl:
                out.append(self.say("p_bowl", name=name, wkts=sum(number(b["wickets"]) for b in bowl), runs=sum(number(b["runs"]) for b in bowl)))
        for p in rows(self.tables, "players"):
            if p["player"] == name:
                out.append(self.say("p_all", name=name, m=p["matches"], runs=p["runs"], hs=p["highest"], wkts=p["wickets"]))
        return out

    def compare(self, names, career):
        out, won, played = [], {}, 0
        for topic, word in (("runs", "w_runs"), ("wickets", "w_wickets"), ("strike", "w_strike"), ("sixes", "w_sixes")):
            ranks = self.ranking(topic, career, 4, names)
            if len(ranks) < 2:
                continue
            out.append(f"{self.p[word]}: " + self.comma.join(f"{n} {show(v)}" for n, v in ranks))
            if ranks[0][1] > ranks[1][1]:
                won[ranks[0][0]] = won.get(ranks[0][0], 0) + 1
                played += 1
        if not out:
            return [line for n in names for line in self.player(n)]
        order = sorted(won, key=lambda n: -won[n])
        if order and (len(order) == 1 or won[order[0]] > won[order[1]]):
            return out + [self.say("c_ahead", name=order[0], k=won[order[0]], n=played)]
        return out + [self.say("c_level")]

    def topic(self, topic, career, limit, names):
        if topic in boards.RANKED:
            return self.top(topic, career, limit, names)
        if topic == "partner":
            return self.pair()
        if topic == "overs":
            return self.big_over()
        if topic == "results":
            return self.last_line()
        if topic == "teams":
            t = sorted((r for r in rows(self.tables, "teams") if number(r["won"])), key=lambda r: -r["won"])
            if t:
                line = f"{self.p['n_teams']}: {t[0]['team']} ({show(t[0]['won'])}/{show(t[0]['matches'])}){self.stop}"
                return [line]
            return self.last_line()
        return []


def write(meant, lang, tables, info, last):
    w = Writer(lang, tables, info, last)
    intent, career, names = meant["intent"], meant["career"], meant["names"]
    if intent == "hello":
        return [w.say("hello"), w.say("law_list")]
    if intent == "rule":  # a cricket Law, in our own short words
        law = next((x for x in BRAIN["laws"] if x["id"] == meant["law"]), None)
        if not law:
            return [w.say("law_list")]
        return [(w.say("law_head", n=law["law"]) + " " if law["law"] else "") + law["text"][lang], w.say("law_note")]
    if intent is None:
        return [w.say("unsure")] if tables else [w.say("no_data")]
    if intent == "topic":
        out = [line for t in meant["topics"] for line in w.topic(t, career, meant["limit"], names)]
    elif intent == "player":
        out = [line for n in names for line in w.player(n)]
    elif intent == "compare":
        out = w.compare(names, career)
    elif intent == "best":
        whole = career or not info
        star = w.star(tables, "star_all" if whole else "star")
        out = [w.say("star_all" if whole else "star", name=star[0], why=star[1])] if star else []
    elif intent == "score":
        out = w.scores() + w.outcome() if info else w.last_line()
    elif intent == "dashboard":
        out = (w.scores() + w.outcome() if info and not career else [w.say("played", n=len(tables["matches"]["rows"]))] if "matches" in tables else []) + w.top("runs", career, 1, []) + w.top("wickets", career, 1, [])
    else:
        out = {"report": w.report, "caption": w.caption, "predict": w.predict, "tips": w.tips}[intent]()
    return list(dict.fromkeys(out)) or [w.say("no_data")]
