"""Question in, answer and dashboard out. chat() lets a language model do the talking (talk.py);
answer() is our own engine, used when there is no model to ask."""
import re

import talk
from boards import make
from nlu import TOPICS, language, understand
from spec import clean_widgets
from write import write


def answer(question, tables, info=None, lang="en", before="", last=None):
    meant = understand(question, tables, before)
    spoken = language(question, lang)
    if meant["career"]:
        info = None  # about all matches, not the open one
    lines = write(meant, spoken, tables, info, last)
    one_match = last["where"] if last and not info else []
    widgets = clean_widgets([w for w in make(meant, tables, one_match) if w], tables)
    return {"answer": "\n".join(lines), "title": "", "widgets": widgets, "mode": "own", "understood": meant["intent"] is not None}


def chat(question, tables, info=None, lang="en", history=(), before="", last=None):
    """The model writes and names the boards; the boards are drawn from the tables, as always.
    Raises talk.Unavailable when the model is set up but silent and our engine has no answer either."""
    before = before or (history[-1]["q"] if history else "")
    try:
        got = talk.ask(question, list(history), tables, info, language(question, lang), last, lang)
    except talk.Unavailable:
        if not talk.ready():
            return answer(question, tables, info, lang, before, last)
        # the model is silent: our engine may give numbers this question itself asks for, but it
        # does not guess at a follow-up or paste a Law where a verdict was wanted
        intent = understand(question, tables)["intent"]
        if intent in (None, "rule", "hello") or (intent == "topic" and not any(re.search(words, question.casefold()) for words in TOPICS.values())):
            raise
        return answer(question, tables, info, lang, "", last)
    meant = got["meant"]
    one_match = last["where"] if last and not info else []
    widgets = clean_widgets([w for w in make(meant, tables, one_match) if w], tables) if meant else []
    return {"answer": got["answer"], "title": "", "widgets": widgets, "mode": "chat", "understood": True, "model": got["model"], "seconds": got["seconds"]}
