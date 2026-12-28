"""Question in, answer and dashboard out. The scorer app has the same thing in JavaScript
(scorer/src/ai/), so it works with no internet; test_ai.py keeps the two giving the same answers."""
from boards import make
from nlu import language, understand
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
