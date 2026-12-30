"""python -m unittest (in backend-go/ai). No network needed.

The language model (talk.py) is never called here: its answers are made up by the tests. The scorer
app keeps a copy of brain.json for its rules pages (scorer/scripts/seo.mjs): after a change to
brain.json run this with UPDATE=1, which copies it."""
import io
import json
import os
import pathlib
import re
import threading
import unittest
import urllib.error
import urllib.request
from unittest import mock

import app
import club
import mind
import nlu
import talk
from spec import clean_history, clean_info, clean_tables, clean_widget, clean_widgets

MATCH = {
    "batting": {"columns": ["innings", "team", "player", "runs", "balls", "fours", "sixes", "strike_rate"],
                "rows": [["Asad XI", "Asad XI", "Asad Khan", 40, 20, 4, 2, 200.0], ["Asad XI", "Asad XI", "Gufran", 12, 15, 1, 0, 80.0], ["Hamid XI", "Hamid XI", "Hamid", 51, 30, 5, 3, 170.0]]},
    "bowling": {"columns": ["innings", "team", "player", "overs", "maidens", "runs", "wickets", "economy"],
                "rows": [["Asad XI", "Hamid XI", "Zaid", "3.4", 0, 20, 3, 5.5]]},
    "overs": {"columns": ["innings", "over", "runs", "wickets", "total"], "rows": [["Asad XI", 1, 8, 0, 8], ["Asad XI", 2, 4, 1, 12], ["Hamid XI", 1, 11, 0, 11]]},
    "partnerships": {"columns": ["innings", "wicket", "pair", "runs", "balls"], "rows": [["Asad XI", 1, "Asad Khan & Gufran", 30, 22]]},
}
CAREER = {
    "players": {"columns": ["player", "team", "matches", "runs", "highest", "average", "strike_rate", "fours", "sixes", "wickets", "economy", "catches"],
                "rows": [["Asad Khan", "Asad XI", 3, 90, 40, 30.0, 150.0, 9, 4, 2, 6.0, 1]]},
    "teams": {"columns": ["team", "matches", "won", "lost", "tied", "win_percent"], "rows": [["Asad XI", 3, 2, 1, 0, 66.7]]},
    "matches": {"columns": ["date", "team1", "score1", "team2", "score2", "result"], "rows": [["2026-12-01", "Asad XI", "90/3", "Hamid XI", "80/10", "Asad XI won"]]},
}
WEB = club.build(
    [{"name": "Gufran", "role": "Bowler", "totals": {"matches": 2, "runs": 63, "highest": 57, "sixes": 3, "wickets": 4, "best_wickets": 4}, "rating": {"rated": True, "overall": 60}}],
    [{"id": 1, "match_date": "2026-09-27", "opponent": "U", "result": "Won", "our_score": "50/6", "opponent_score": "50/10"}],
    [{"match_date": "2026-09-27", "opponent": "U", "batting": [{"player_name": "Gufran", "runs": 6, "balls_faced": 6, "fours": 1, "sixes": 0}],
      "bowling": [{"player_name": "Gufran", "overs": 8.5, "maidens": 0, "runs_conceded": 53, "wickets": 4}]}])


LIVE = {"teams": ["Asad XI", "Hamid XI"], "date": "2026-12-20", "venue": "", "overs": 4, "bpo": 6, "toss": {"winner": 0, "bat": True},
        "innings": [{"label": "Asad XI", "team": 0, "runs": 52, "wkts": 2, "overs": "4.0", "balls": 24}, {"label": "Hamid XI", "team": 1, "runs": 25, "wkts": 1, "overs": "2.3", "balls": 15}],
        "need": 28, "balls_left": 9, "result": None, "win": {"chasing": 16, "defending": 84}}
FIRST = {**LIVE, "overs": 20, "toss": {"winner": 1, "bat": False}, "innings": [{**LIVE["innings"][0], "wkts": 4}], "need": None, "balls_left": None, "win": None}
DONE = {**LIVE, "need": None, "balls_left": None, "win": None, "result": {"type": "win", "winner": 0, "by": "runs", "n": 26, "note": ""}}
NEW = {**FIRST, "toss": None, "innings": []}
INFOS = {"live": LIVE, "first": FIRST, "done": DONE, "tie": {**DONE, "result": {"type": "tie", "winner": None, "by": "", "n": 0, "note": ""}},
         "rain": {**DONE, "result": {"type": "noresult", "winner": None, "by": "", "n": 0, "note": "Rain stopped play"}}, "new": NEW, "none": None}
TABLES = {"all": {**MATCH, **CAREER}, "match": MATCH, "career": CAREER, "empty": {}}
ROOT = pathlib.Path(__file__).parent.parent.parent
UPDATE = os.environ.get("UPDATE") == "1"

LAWS = {  # question: the Law it is about
    "wicket keeper ne stumping ke liye haath pehle la diya toh out hai ya nahi": "keeper_front", "keeper ke gloves stump ke aage the": "keeper_front", "stumping kab hoti hai": "stumped", "wide ball pe stumping out hai kya": "stumped",
    "lbw ka rule kya hai": "lbw", "non striker pehle crease se bahar nikal gaya": "mankad", "mankad allowed hai": "mankad", "dono batsman ek hi end pe hai kaun out": "same_end",
    "bowler ke haath se lag ke ball non striker ke stump pe lagi": "straight_drive", "run out mein bat line par tha": "runout", "boundary pe catch pakad ke rassi chhu li": "boundary_catch", "glove se lag ke catch out hai": "glove_catch",
    "free hit pe run out": "free_hit", "kamar ke upar full toss": "noball_height", "no ball mein pair line par tha": "noball_foot", "no ball pe catch out hai ya nahi": "noball_out", "no ball kab hoti hai": "noball_other",
    "wide kab hoti hai": "wide", "hit wicket kya hai": "hit_wicket", "batsman ne ball ko do baar mara": "hit_twice", "batsman ne haath se ball rok li": "obstruct", "naya batsman 5 minute late aaya": "timed_out",
    "retired hurt wapas aa sakta hai": "retired", "dead ball kab hoti hai": "dead_ball", "overthrow ke kitne run": "overthrow", "leg bye kab milta hai": "leg_bye", "short run kya hota hai": "short_run",
    "ball keeper ke peeche rakhe helmet ko lagi": "helmet_penalty", "fake fielding": "fake_field", "substitute bowling kar sakta hai": "substitute", "catch out pe batsman cross ho gaye strike kiski": "crossing",
    "appeal nahi ki to out hai": "appeal", "bails pehle se giri thi": "wicket_down", "ek over mein kitne ball": "over", "ball pe thook laga sakte hai": "tamper", "bowled out hai agar gilli nahi giri": "wicket_down",
    "catch out hai agar umpire ko lag ke pakda": "caught", "boundary rope ko ball lagi to four hai ya six rule": "boundary", "match tie hua to kya hota hai rule": "tie",
    "स्टंपिंग का नियम": "stumped", "नो बॉल पर कैच आउट है या नहीं": "noball_out", "यष्टिचीत कधी होतो": "stumped", "اسٹمپنگ کب ہوتی ہے": "stumped", "نو بال پر کیچ آؤٹ ہے یا نہیں": "noball_out", "ما هو الوايد": "wide",
    "no ball aur wide dono ho to": "noball_wide", "daudte hue bat chhoot gaya crease mein run out": "bat_dropped", "fielder ke haath se lag ke six gaya": "deflect_six", "fielder ne topi se catch pakda": "illegal_field",
    "fielder gloves pehen sakta hai": "keeper_gear", "switch hit allowed hai": "switch_hit", "ball kho gayi to kitne run": "lost_ball", "last man akela khel sakta hai": "last_man", "ek bowler kitne over daal sakta hai": "bowler_overs",
    "powerplay ka rule": "powerplay", "bowler ne bina bataye haath badal liya": "bowler_side", "bowler ko chot lagi over ke beech": "bowler_injured", "fielding team time waste kar rahi hai": "time_wasting",
    "batsman pitch par daud raha hai danger area": "pitch_run", "batsman galti se bahar chala gaya": "recall", "umpire apna faisla badal sakta hai": "umpire_decision", "follow on kab hota hai": "follow_on", "innings declare kab kar sakte": "declaration",
    "bat kitna lamba ho sakta hai": "bat_size", "ball ka wazan kitna hota hai": "ball_size", "pitch kitni lambi hoti hai": "pitch_size", "ek team mein kitne khiladi": "players", "ball umpire ko lagi to run": "umpire_hit", "toss ka rule": "toss",
    "cricket ke rule batao": "", "क्रिकेट के नियम": "", "کرکٹ کے قوانین": "", "قوانين الكريكيت": "", "क्रिकेटचे नियम": "",
}
ASKED = {  # question: what it means
    "match report likho": "report", "मैच की रिपोर्ट लिखो": "report", "is match ki kahani sunao": "report", "سامنے والا میچ کیسا رہا": None,
    "caption for whatsapp": "caption", "insta post bana do": "caption",
    "kon jitega": "predict", "who will win this": "predict", "من سيفوز": "predict", "कोण जिंकेल": "predict", "کون جیتے گا": "predict", "kitna score banega": "predict",
    "ab kya karu": "tips", "salah do": "tips", "what should we do now": "tips", "best player": "best", "aaj ka hero kaun": "best", "man of the match kaun hai": "best",
    "score kya hai": "score", "kitne run chahiye": "score", "mera dasbord bnao": "dashboard", "meri career dashboard": "dashboard",
    "sabse zyada chhakke": "sixes", "who hit most sixes": "sixes", "छक्के किसने मारे": "sixes", "sabse tej kaun khela": "strike", "kanjoos bowler kaun": None, "top 3 wickets": "wickets", "kitne wicket gire": "wickets",
    "har over ke run": "overs", "best partnership": "partner", "konsi team sabse zyada jeeti": "teams", "purane match dikhao": "results", "top 3 run": "runs", "sabse zyada catch": "catches", "fours": "fours", "best economy": "economy",
    "asad ki performance": "player", "gufraan ka record": "player", "गुफरान ने कितने रन बनाए": "player", "گفران کی رپورٹ": "player", "أداء غفران": "player", "Hamid": "player", "hamid ka career": "player",
    "Asad aur Hamid compare": "compare", "asad vs hamid": "compare", "असद और हामिद की तुलना": "compare", "hello": "hello", "tum kya kar sakte ho": "hello",
    **{q: "rule" for q in LAWS}, "xyz qwerty": None, "biryani recipe": None,
}


def keys(question, tables):
    return [w["title_key"] for w in mind.answer(question, tables)["widgets"]]


def ideas():
    """Every idea button of both apps, in every language."""
    for line in (ROOT / "backend-go/migrations/translations.txt").read_text(encoding="utf-8").splitlines():
        key, *texts = [p.strip() for p in line.split(" | ")]
        if "ai_i_" in key:
            for text in texts:
                yield key.startswith("k_ai_"), key.split("_ai_i_")[1], text


class Spec(unittest.TestCase):
    def test_tables(self):
        self.assertEqual(clean_tables(MATCH), MATCH)
        for bad in ([], {"a b": {"columns": ["x"], "rows": []}}, {"t": {"columns": ["x"], "rows": [[1, 2]]}}, {"t": {"columns": ["x;"], "rows": []}}, {f"t{i}": {"columns": ["x"], "rows": []} for i in range(13)}):
            with self.assertRaises(ValueError):
                clean_tables(bad)
        self.assertEqual(clean_tables({"t": {"columns": ["x"], "rows": [[{"a": 1}], [True]]}})["t"]["rows"], [["{'a': 1}"], ["True"]])

    def test_widgets(self):
        ok = {"kind": "bar", "title": "Runs", "table": "batting", "x": "player", "y": ["runs"], "where": [], "sort": "runs", "desc": True, "limit": 5, "agg": "none", "split": ""}
        self.assertEqual(clean_widget(ok, MATCH)["y"], ["runs"])
        for change in ({"table": "secret"}, {"kind": "html"}, {"x": "nope"}, {"y": ["nope"]}, {"y": ["player"]}, {"where": [{"col": "nope", "op": "eq", "value": "1"}]}, {"where": [{"col": "runs", "op": "drop", "value": "1"}]}):
            self.assertIsNone(clean_widget({**ok, **change}, MATCH), change)
        self.assertEqual(clean_widget({**ok, "limit": 10**9}, MATCH)["limit"], 30)
        self.assertEqual(len(clean_widgets([ok] * 50, MATCH)), 8)
        self.assertEqual(clean_widgets("x", MATCH), [])


class Understanding(unittest.TestCase):
    def test_questions(self):
        for q, want in ASKED.items():
            got = nlu.understand(q, TABLES["all"])
            with self.subTest(q):
                if want in nlu.TOPICS:
                    self.assertEqual((got["intent"], got["topics"][0]), ("topic", want))
                elif want:
                    self.assertEqual(got["intent"], want)

    def test_laws(self):
        for q, want in LAWS.items():
            self.assertEqual(nlu.understand(q, TABLES["all"]).get("law"), want, q)
        for q in [q for q in ASKED if q not in LAWS] + [text for _, name, text in ideas() if name != "rules"]:
            self.assertIsNone(nlu.law_of(q.casefold()), q)
        for law in nlu.BRAIN["laws"]:
            self.assertEqual(set(law["text"]), set(nlu.BRAIN["phrases"]), law["id"])
            self.assertTrue(all(len(x) > 40 for x in law["text"].values()), law["id"])
        out = mind.answer("no ball pe catch out hai ya nahi", MATCH, LIVE)
        self.assertIn("Law 21.18. No ball par out", out["answer"])
        self.assertEqual(out["widgets"], [])

    def test_nonsense_is_not_understood(self):
        for q in ("xyz qwerty", "biryani recipe", "???", "12345"):
            self.assertFalse(mind.answer(q, MATCH, LIVE)["understood"], q)

    def test_names(self):
        for q, want in {"asad": ["Asad Khan"], "gufraan": ["Gufran"], "hamed ne kya kiya": ["Hamid"], "असद": ["Asad Khan"], "حامد": ["Hamid"], "run": [], "asad khan aur zaid": ["Asad Khan", "Zaid"]}.items():
            self.assertEqual(nlu.names_in(q, MATCH), want, q)

    def test_follow_up(self):
        self.assertEqual(nlu.understand("uska strike rate", MATCH, "Asad ki performance")["names"], ["Asad Khan"])
        self.assertEqual(nlu.understand("top 10 dikhao", MATCH, "sabse zyada chhakke")["topics"], ["sixes"])

    def test_language(self):
        for q, want in {"match report likho": "hx", "salah do": "hx", "lbw ka rule": "hx", "stumping kab hoti": "hx", "score batao": "hx", "kon jitega": "hx", "best player kaun": "hx", "run out pe bat line par": "hx", "who will win": "en", "top 5 run scorers": "en", "best player": "en", "what is a no ball": "en", "write a report": "en", "रिपोर्ट लिखो": "hi", "अहवाल लिहा": "mr", "اكتب تقرير المباراة": "ar", "میچ رپورٹ لکھو": "ur"}.items():
            self.assertEqual(nlu.language(q, "en"), want, q)

    def test_every_idea_button_works_in_every_language(self):
        want = {"runs": "top_runs", "wickets": "top_wickets", "overs": "run_flow", "partner": "partnerships", "teams": "team_wins", "sixes": "sixes", "results": "results"}
        intents = {"report": "report", "predict": "predict", "tips": "tips", "caption": "caption", "match": "dashboard", "career": "dashboard", "club": "dashboard", "rules": "rule"}
        seen = 0
        for web, name, text in ideas():
            seen += 1
            tables = WEB if web else TABLES["all"]
            with self.subTest(text):
                if name in want:
                    self.assertEqual(keys(text, tables)[0], want[name])
                else:
                    self.assertEqual(nlu.understand(text, tables)["intent"], intents[name])
        self.assertGreater(seen, 30)


class Writing(unittest.TestCase):
    def test_every_language_has_every_sentence(self):
        first = nlu.BRAIN["phrases"]["en"]
        for lang, p in nlu.BRAIN["phrases"].items():
            self.assertEqual(set(p), set(first), lang)
            for k in p:
                self.assertEqual(sorted(re.findall(r"{\w+}", p[k])), sorted(re.findall(r"{\w+}", first[k])), (lang, k))

    def test_result_and_need(self):
        self.assertIn("Asad XI won by 26 runs.", mind.answer("write a match report", MATCH, DONE)["answer"])
        self.assertIn("Hamid XI need 28 runs from 9 balls.", mind.answer("who will win", MATCH, LIVE)["answer"])
        self.assertIn("16%", mind.answer("who will win", MATCH, LIVE)["answer"])
        # 52 off 24 with four down: 96 balls more at nine tenths of the rate
        self.assertIn("about 239.", mind.answer("who will win", MATCH, FIRST)["answer"])

    def test_no_data(self):
        self.assertEqual(mind.answer("dashboard", {})["widgets"], [])
        self.assertTrue(mind.answer("dashboard", {})["answer"])

    def test_nothing_left_unfilled(self):
        for case in asked():
            self.assertNotRegex(case["out"]["answer"], r"[{}]|None|nan", case["q"])
            self.assertTrue(case["out"]["answer"], case["q"])

    def test_the_scorer_app_has_the_same_rules(self):
        copy = ROOT / "scorer/src/ai/brain.json"
        brain = (ROOT / "backend-go/ai/brain.json").read_text(encoding="utf-8")
        if UPDATE:
            copy.write_text(brain, encoding="utf-8", newline="\n")
        self.assertEqual(copy.read_text(encoding="utf-8"), brain)

    def test_not_understood_draws_nothing(self):
        out = mind.answer("xyz qwerty", TABLES["all"])
        self.assertFalse(out["understood"])
        self.assertEqual(out["widgets"], [])


def said(**parts):
    """What the model would send back."""
    return json.dumps({"answer": "Not out.", "show": [], "players": [], "limit": 5, "career": False, **parts})


class Talking(unittest.TestCase):
    def chat(self, *replies, question="lbw hai kya", tables=None, history=(), key="k", **more):
        """replies: what each model sends in turn: its text, or an exception when it cannot be reached."""
        got = [r if isinstance(r, Exception) else {"choices": [{"message": {"content": r}}]} for r in replies]
        with mock.patch.object(talk, "KEY", key), mock.patch.object(talk, "fetch", side_effect=got) as fetch:
            out = mind.chat(question, TABLES["all"] if tables is None else tables, clean_info(LIVE), "en", list(history), **more)
        return out, [json.loads(c[0][0].data) for c in fetch.call_args_list], fetch

    def test_the_model_talks_and_our_boards_draw(self):
        out, _, _ = self.chat(said(answer="**Not out.** Ball leg stump ke bahar pitch hui.\n\n\nLaw 36."))
        self.assertEqual(out["answer"], "Not out. Ball leg stump ke bahar pitch hui.\nLaw 36.")
        self.assertEqual((out["widgets"], out["mode"]), ([], "chat"))
        out, _, _ = self.chat(said(show=["sixes", "nonsense"], limit=3))
        self.assertEqual([(w["title_key"], w["limit"]) for w in out["widgets"]], [("sixes", 3)])
        out, _, _ = self.chat(said(show="runs", limit="10"))
        self.assertEqual(out["widgets"][0]["limit"], 10)
        out, _, _ = self.chat(said(show=["player"], players=["asad khan", "Nobody"]))
        self.assertEqual({f["value"] for w in out["widgets"] for f in w["where"]}, {"Asad Khan"})
        self.assertEqual(out["widgets"][0]["kind"], "stat")
        out, _, _ = self.chat(said(show=["player"], players=["Asad Khan", "Gufran"]))  # never one tile that adds two people
        self.assertEqual({w["kind"] for w in out["widgets"]}, {"bar"})
        out, _, _ = self.chat(said(show=["compare"], players=["Hamid"]))
        self.assertEqual(out["widgets"][0]["kind"], "stat")
        out, _, _ = self.chat(said(show=["dashboard"], limit=999, players="x"))
        self.assertGreater(len(out["widgets"]), 3)
        out, _, _ = self.chat("```json\n" + said(show=["report"]) + "\n```")
        self.assertTrue(out["widgets"])
        self.assertEqual(talk.tidy("दुसर्\u200dया\x00x"), "दुसर्\u200dया x")

    def test_the_model_reads_the_chat_the_numbers_and_the_law(self):
        _, sent, fetch = self.chat(said(), question="haan ya na", history=[{"q": "ball leg stump ke bahar pitch ho to lbw out hai", "a": "Law 36...", "shown": True}])
        msgs = sent[0]["messages"]
        self.assertEqual([m["role"] for m in msgs], ["system", "user", "assistant", "user"])
        self.assertEqual((msgs[2]["content"], msgs[-1]["content"]), ("Law 36... [charts were shown under this answer]", "haan ya na"))
        self.assertIn("Law 36", msgs[0]["content"])  # our note on the Law of the question before
        self.assertIn("Asad Khan,40,20", msgs[0]["content"])
        self.assertIn('"need":28', msgs[0]["content"])
        self.assertIn("Our guess for the latest message: Hinglish", msgs[0]["content"])
        self.assertNotIn("{style}", msgs[0]["content"])
        self.assertEqual(sorted(sent[0]), ["max_tokens", "messages", "model", "reasoning_effort", "response_format"])
        self.assertEqual(fetch.call_args[0][0].get_header("Authorization"), "Bearer k")

    def test_the_language_is_guessed_only_with_something_to_go_by(self):
        for q, lang, want in (("is that out", "hi", "guess for the latest message: English"), ("top 10", "ur", "too short for us to tell"), ("Gufran", "en", "too short for us to tell"),
                              ("नो बॉल", "en", "latest message: Hindi"), ("yes or no", "mr", "reply in Marathi")):
            self.assertIn(want, talk.guess(q, nlu.language(q, lang), lang), q)

    def test_the_next_model_is_asked(self):
        for first in (urllib.error.HTTPError("u", 429, "Too Many", {}, io.BytesIO(b'[{"error":{"message":"quota, key k"}}]')), TimeoutError(), None, '{"answer": "Not out. Ball', "not json", json.dumps({"answer": ""}), json.dumps([1])):
            out, sent, _ = self.chat(first, said(answer="Na."), question="haan ya na")
            self.assertEqual((out["answer"], [b["model"] for b in sent]), ("Na.", talk.MODELS[:2]), first)
        self.assertEqual(talk.why(urllib.error.HTTPError("u", 400, "Bad", {}, io.BytesIO(b'{"error":{"message":"bad key k1"}}'))), "bad key k1")
        with mock.patch.object(talk, "KEY", "k1"):
            self.assertEqual(talk.why(urllib.error.HTTPError("u", 400, "Bad", {}, io.BytesIO(b'{"error":{"message":"bad key k1"}}'))), "bad key ***")

    def test_a_silent_model(self):
        down = [TimeoutError()] * len(talk.MODELS)
        out, _, _ = self.chat(*down, question="top 3 run")  # numbers this question itself asks for: our engine has them
        self.assertEqual(out["mode"], "own")
        self.assertTrue(out["widgets"])
        for q in ("haan ya na", "lbw ka rule kya hai", "hello"):  # no guessing at a follow-up, no pasted Law
            with self.assertRaises(talk.Unavailable):
                self.chat(*down, question=q)
        with self.assertRaises(talk.Unavailable):  # "top 10" alone leans on the chat: not ours to guess
            self.chat(*down, question="top 10", history=[{"q": "sabse zyada chhakke", "a": "x"}])
        with mock.patch.object(talk, "KEY", "k"), mock.patch.object(talk, "fetch", side_effect=down):
            server = app.ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
            threading.Thread(target=server.handle_request, daemon=True).start()
            req = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/ask", json.dumps({"question": "haan ya na"}).encode())
            with self.assertRaises(urllib.error.HTTPError) as err:
                urllib.request.urlopen(req, timeout=10)
            server.server_close()
        self.assertEqual((err.exception.code, json.loads(err.exception.read())), (503, {"error": "busy"}))

    def test_no_key_no_model(self):
        out, _, fetch = self.chat(said(), question="haan ya na", key="")
        self.assertEqual((out["mode"], out["understood"], fetch.called), ("own", False, False))

    def test_a_trickle_does_not_outlast_the_clock(self):
        class Slow:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read1(self, n): return b" "
        clock = iter(range(0, 1000, 5))
        with mock.patch.object(talk.urllib.request, "urlopen", return_value=Slow()), mock.patch.object(talk.time, "monotonic", side_effect=lambda: next(clock)):
            with self.assertRaises(TimeoutError):
                talk.fetch(None, 100)

    def test_history_is_checked(self):
        self.assertEqual(clean_history([{"q": " a\nb ", "a": "x" * 5000, "shown": 1}, {"a": "no question"}, "x", {"q": 5}])[0], {"q": "a b", "a": "x" * 1200, "shown": False})
        self.assertEqual(len(clean_history([{"q": str(i)} for i in range(20)])), 6)
        self.assertEqual(clean_history("x"), [])
        reply = {"choices": [{"message": {"content": said()}}]}
        with mock.patch.object(talk, "KEY", "k"), mock.patch.object(talk, "fetch", return_value=reply) as fetch:
            out = app.handle({"question": "haan ya na", "lang": "hi", "tables": MATCH, "info": LIVE, "history": [{"q": "lbw?", "a": "Not out"}]})
        self.assertEqual(out["answer"], "Not out.")
        self.assertEqual(len(json.loads(fetch.call_args[0][0].data)["messages"]), 4)

    def test_the_sheet_keeps_whole_rows(self):
        long = "Mohammed Abdul Rahman Khan"
        big = {"batting": {"columns": ["player", "runs"], "rows": [[f"P{i}, Jr", i] for i in range(200)]},
               "overs": {"columns": ["bowler", "runs"], "rows": [[long * 3, i] for i in range(200)]}, "partnerships": {"columns": ["pair", "runs"], "rows": [[long * 20, i] for i in range(200)]},
               "players": {"columns": ["player", "runs", "wickets"], "rows": [[f"{long} {i}", i, 0] for i in range(120)] + [["Bowler", 0, 50]]}}
        text = talk.sheet(big, None, None)
        self.assertIn("TABLE batting (first 44 of 200 rows)", text)
        self.assertIn("P0  Jr,0", text)
        self.assertLessEqual(len(text), talk.MAX_SHEET)
        self.assertLess(text.index("TABLE players"), text.index("TABLE partnerships"))  # careers before the bulky tables
        self.assertIn("player,runs,wickets\nBowler,0,50\n" + long + " 119,119,0", text)  # best first
        for line in text.split("TABLE partnerships")[1].split("\n\n")[0].split("\n")[1:]:
            self.assertRegex(line, r"^(pair,runs|(%s){20},\d+|)$" % long)  # no row cut in the middle
        self.assertEqual(talk.sheet({}, None, None), "(no matches scored yet)")


def asked():
    texts = list(ASKED) + [text for web, _, text in ideas() if not web]
    todo = [(q, "all", "live", "en", "") for q in texts]
    todo += [(q, tables, info, lang, "") for q in ("match report", "caption likho", "kaun jeetega", "salah do", "best player", "score batao", "dashboard", "मैच रिपोर्ट", "अहवाल लिहा", "تقرير المباراة", "میچ رپورٹ", "teams", "asad vs hamid", "career dashboard")
             for tables, info in (("all", "first"), ("all", "done"), ("match", "tie"), ("match", "rain"), ("all", "new"), ("career", "none"), ("empty", "none")) for lang in ("en",)]
    todo += [("uska strike rate", "all", "live", "hi", "Asad ki performance"), ("top 10 dikhao", "all", "live", "ur", "sabse zyada chhakke"), ("Hamid", "all", "live", "ar", ""), ("Hamid", "all", "live", "mr", "")]
    return [{"q": q, "tables": tables, "info": info, "lang": lang, "before": before, "out": mind.answer(q, TABLES[tables], clean_info(INFOS[info]), lang, before)} for q, tables, info, lang, before in todo]


class Club(unittest.TestCase):
    def test_overs_are_cricket_notation(self):
        self.assertEqual(club.balls_of(8.5), 53)
        self.assertEqual(WEB["bowling"]["rows"][0][-1], 6.0)

    def test_web_answers_carry_their_tables(self):
        with mock.patch.object(club, "tables", return_value=WEB):
            out = app.handle({"app": "web", "question": "top runs", "tables": {"evil": 1}})
        self.assertEqual(set(out["tables"]), {w["table"] for w in out["widgets"]})


    def test_last_match_report(self):
        out = mind.answer("write the last match report", WEB, None, "en", "", club.last_match(WEB))
        self.assertIn("2026-09-27", out["answer"])
        self.assertIn("4 wickets for 53 runs", out["answer"])
        self.assertEqual({f["value"] for f in out["widgets"][0]["where"]}, {"2026-09-27", "U"})


class Info(unittest.TestCase):
    def test_bad_state_is_ignored(self):
        self.assertEqual(clean_info(LIVE)["need"], 28)
        for change in ({"teams": ["A"]}, {"need": "x"}, {"need": -1}, {"innings": [{}]}, {"toss": {"winner": 7}}, {"bpo": 99}, {"win": {"chasing": 500, "defending": 1}}):
            self.assertIsNone(clean_info({**LIVE, **change}), change)
        for raw in (None, [], "x", {}):
            self.assertIsNone(clean_info(raw))


if __name__ == "__main__":
    unittest.main()
