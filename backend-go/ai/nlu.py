"""Understanding a question: its language, what it is about, and which players it names.

Our own small engine: it answers when no language model is set up or the model cannot be reached (talk.py). Two parts work together: word patterns for the common
cricket words in English, Hinglish, Hindi, Marathi, Arabic and Urdu, and a little model learned
from the example questions below (it compares groups of three letters, so it copes with typing
mistakes and with speech that was written down a little wrong). All it
knows is in brain.json: to teach it something new, add example questions there."""
import json
import math
import pathlib
import re
from collections import Counter

BRAIN = json.loads((pathlib.Path(__file__).parent / "brain.json").read_text(encoding="utf-8"))
TOPICS, INTENTS, EXAMPLES = BRAIN["topics"], BRAIN["intents"], BRAIN["examples"]
HINGLISH, ENGLISH, LETTERS = set(BRAIN["hinglish"]), set(BRAIN["english"]), BRAIN["letters"]
SURE, CLEAR = BRAIN["sure"], BRAIN["clear"]  # below SURE the model says it did not understand

def plain(text):
    return " ".join(re.sub(r"[^\w\u0900-\u097f]+", " ", str(text).casefold()).split())


def grams(text):
    s = f"  {plain(text)} "
    return Counter(s[k:k + 3] for k in range(len(s) - 2))


class Model:
    def __init__(self, examples):
        rows = [(label, grams(q)) for label, qs in examples.items() for q in qs]
        seen = Counter(g for _, c in rows for g in c)
        self.idf = {g: math.log((1 + len(rows)) / (1 + n)) + 1 for g, n in seen.items()}
        self.rows = [(label, self.vector(c)) for label, c in rows]

    def vector(self, counts):
        v = {g: (1 + math.log(n)) * self.idf.get(g, 5.0) for g, n in counts.items()}
        size = math.sqrt(sum(x * x for x in v.values())) or 1.0
        return {g: x / size for g, x in v.items()}

    def guess(self, text):
        """(label, how sure from 0 to 1): the nearest examples decide, two near ones count more than one."""
        v = self.vector(grams(text))
        near = {}
        for label, row in self.rows:
            near.setdefault(label, []).append(sum(x * row[g] for g, x in v.items() if g in row))
        score = {label: max(s) + 0.25 * (sorted(s)[-2] if len(s) > 1 else 0) for label, s in near.items()}
        best = max(score, key=score.get)
        return best, min(1.0, score[best])


MODEL = Model(EXAMPLES)

# ---------------------------------------------------------------- language

def language(question, app):
    """en, hx (Hindi in Roman letters), hi, mr, ar or ur."""
    if re.search(r"[\u0900-\u097f]", question):
        return "mr" if app == "mr" or re.search(BRAIN["marathi"], question) else "hi"
    if re.search(r"[\u0600-\u06ff]", question):
        return "ur" if re.search(BRAIN["urdu"], question) or (app == "ur" and "ال" not in question) else "ar"
    words = plain(question).split()
    hindi, english = sum(w in HINGLISH for w in words), sum(w in ENGLISH for w in words)
    if hindi > english or (hindi and hindi == english):
        return "hx"
    return "en" if english or app == "en" else app


# ---------------------------------------------------------------- names

SAME = {"q": "k", "z": "j", "w": "v", "x": "ks"}
NOT_NAMES = {w for qs in EXAMPLES.values() for q in qs for w in plain(q).split()} | HINGLISH | ENGLISH | set("team match player players khiladi top runs run".split())


def skeleton(word):
    """The consonants of a name, the same whether it was written गुफ़रान, گفران or Gufran."""
    w = word.casefold()
    first = "a" if re.match(r"[aeiou\u0905-\u0914اعأإآ]", w) else ""
    w = re.sub(r"ph", "f", w)
    w = re.sub(r"([bcdgjklprst])h", r"\1", w)
    out = "".join(SAME.get(c, c) if c.isascii() else LETTERS.get(c, "") for c in w)
    out = re.sub(r"[aeiouyv]", "", out)
    return first + re.sub(r"(.)\1+", r"\1", out)


def people(tables):
    out = []
    for name in ("batting", "bowling", "players"):
        t = tables.get(name)
        if t and "player" in t["columns"]:
            k = t["columns"].index("player")
            out += [str(r[k]) for r in t["rows"] if r[k]]
    return list(dict.fromkeys(out))


def typos(a, b):
    """How many letters must change to make one word the other."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def names_in(question, tables):
    """Players the question mentions: full name, first or last name, small spelling mistakes, other scripts."""
    words = plain(question).split()
    text = f" {' '.join(words)} "
    exact, close = [], []
    for who in people(tables):
        parts = plain(who).split()
        if not parts:
            continue
        if f" {' '.join(parts)} " in text or any(len(p) > 2 and p in words and (p not in NOT_NAMES) for p in parts):
            exact.append(who)
            continue
        for w in words:
            if w in NOT_NAMES or len(w) < 3:
                continue
            if w.isascii():
                near = any(len(p) > 3 and len(w) > 3 and w[0] == p[0] and typos(w, p) <= (1 if len(p) < 7 else 2) for p in parts)
            else:
                near = any(len(skeleton(p)) >= 3 and skeleton(p) == skeleton(w) for p in parts)
            if near:
                close.append(who)
                break
    whole = [w for w in exact if f" {plain(w)} " in text and len(plain(w).split()) > 1]
    if whole:  # "Asad Khan" was said in full: not every other Khan too
        covered = {p for w in whole for p in plain(w).split()}
        exact = [w for w in exact if w in whole or any(p in words and p not in covered for p in plain(w).split())]
    return (exact + close)[:4]


# ---------------------------------------------------------------- everything together

def law_of(q):
    """The id of the cricket Law a question is about, "" for the Laws in general, None for neither."""
    cue = re.search(BRAIN["law_cue"], q)
    for law in BRAIN["laws"]:
        if (law["sure"] or cue) and re.search(law["words"], q):
            return law["id"]
    return "" if re.search(BRAIN["law_strong"], q) else None


def understand(question, tables, before=""):
    """{intent, topics, names, limit, career} (and law, for a rule). intent None: not understood."""
    q = question.casefold()
    names = names_in(question, tables)
    if not names and before and re.search(BRAIN["them"], q):
        names = names_in(before, tables)
    number = re.search(r"\b([1-9]|1\d|20)\b", q)
    topics = [t for t, words in TOPICS.items() if re.search(words, q)]
    limit = int(number.group(1)) if number and "overs" not in topics else 5
    career = bool(re.search(BRAIN["career"], q))
    out = {"names": names, "limit": limit, "career": career, "topics": topics}

    law = law_of(q)
    if law is not None:
        return {**out, "intent": "rule", "law": law}
    if re.search(BRAIN["compare"], q) and len(names) > 1:
        return {**out, "intent": "compare"}
    for intent, words in INTENTS:
        if re.search(words, q):
            return {**out, "intent": "player" if names and intent in ("report", "best") else intent}
    if re.search(BRAIN["hello"], q):
        return {**out, "intent": "hello"}
    if re.search(BRAIN["dash"], q):
        return {**out, "intent": "player" if names else "dashboard"}
    if names and (not topics or topics == ["runs"] or len(names) > 1):
        return {**out, "intent": "compare" if len(names) > 1 else "player"}
    if re.search(BRAIN["score"], q) and not set(topics) - {"runs", "results"}:
        return {**out, "intent": "score"}
    if before and number and not topics:  # "top 10 dikhao" after a question about sixes
        old = [t for t, words in TOPICS.items() if re.search(words, before.casefold())]
        if old:
            return {**out, "intent": "topic", "topics": old}
    label, sure = MODEL.guess(question)
    if sure >= CLEAR and label not in TOPICS:  # a clear match with an example says more than one word in it
        return {**out, "intent": label}
    if topics:
        return {**out, "intent": "topic"}
    if sure >= SURE:
        return {**out, "intent": "topic", "topics": [label]} if label in TOPICS else {**out, "intent": label}
    return {**out, "intent": None}
