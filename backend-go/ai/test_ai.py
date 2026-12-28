"""python -m unittest (in backend-go/ai). No network, no key and no anthropic package needed."""
import json
import os
import pathlib
import types
import unittest
from unittest import mock

import app
import basic
import brain
import club
from spec import clean_tables, clean_widget, clean_widgets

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


def keys(question, tables):
    return [w["title_key"] for w in basic.answer(question, tables)["widgets"]]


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


class Basic(unittest.TestCase):
    def test_words(self):
        self.assertEqual(keys("sabse zyada chakke kisne mare", MATCH), ["sixes"])
        self.assertEqual(keys("top 3 wickets", MATCH), ["top_wickets", "bowling_card"])
        self.assertEqual(basic.answer("top 3 run", MATCH)["widgets"][0]["limit"], 3)
        self.assertEqual(keys("mera dasbord banao", MATCH), ["best_score", "total_sixes", "total_wickets", "run_flow", "over_runs", "top_runs", "top_wickets", "partnerships"])
        self.assertFalse(basic.answer("hello", MATCH)["understood"])

    def test_player_names(self):
        w = basic.answer("Asad aur Hamid ko compare karo", MATCH)["widgets"]
        self.assertEqual(w[0]["where"], [{"col": "player", "op": "in", "value": "Asad Khan|Hamid"}])

    def test_no_data(self):
        self.assertEqual(basic.answer("dashboard", {})["widgets"], [])

    def test_every_idea_button_works_in_every_language(self):
        lines = (pathlib.Path(__file__).parent.parent / "migrations/translations.txt").read_text(encoding="utf-8").splitlines()
        seen = 0
        for line in lines:
            key, *texts = [p.strip() for p in line.split(" | ")]
            if not (key.startswith("k_sc_ai_i_") or key.startswith("k_ai_i_")):
                continue
            tables = WEB if key.startswith("k_ai_") else {**MATCH, **CAREER}
            want = {"i_runs": "top_runs", "i_wickets": "top_wickets", "i_overs": "run_flow", "i_partner": "partnerships", "i_teams": "team_wins", "i_sixes": "sixes", "i_results": "results"}
            for text in texts:
                seen += 1
                got = basic.answer(text, tables)
                self.assertTrue(got["understood"], text)
                name = "i_" + key.rsplit("_i_", 1)[1]
                if name in want:
                    self.assertEqual(got["widgets"][0]["title_key"], want[name], text)
                else:
                    self.assertGreater(len(got["widgets"]), 3, text)
        self.assertGreater(seen, 50)


class Club(unittest.TestCase):
    def test_overs_are_cricket_notation(self):
        self.assertEqual(club.balls_of(8.5), 53)
        self.assertEqual(WEB["bowling"]["rows"][0][-1], 6.0)

    def test_web_answers_carry_their_tables(self):
        with mock.patch.object(club, "tables", return_value=WEB), mock.patch.object(brain, "ask", return_value=None):
            out = app.handle({"app": "web", "question": "top runs", "tables": {"evil": 1}})
        self.assertEqual(set(out["tables"]), {w["table"] for w in out["widgets"]})


class Brain(unittest.TestCase):
    def setUp(self):
        brain._day, brain._used = "", 0

    def reply(self, stop, data):
        text = types.SimpleNamespace(type="text", text=json.dumps(data))
        return types.SimpleNamespace(stop_reason=stop, content=[types.SimpleNamespace(type="thinking"), text])

    def run_with(self, reply):
        fake = mock.Mock()
        fake.beta.messages.create.side_effect = reply if isinstance(reply, Exception) else None
        fake.beta.messages.create.return_value = reply
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "test"}), mock.patch.object(brain, "client", return_value=fake), mock.patch.object(brain, "MODEL", "claude-opus-5-6"):
            return brain.ask("q", MATCH, ["Toss: x"], "en", None), fake

    def test_good_answer_and_bad_widget(self):
        w = {"kind": "bar", "title": "Runs", "table": "batting", "x": "player", "y": ["runs"], "split": "", "where": [], "sort": "runs", "desc": True, "limit": 5, "agg": "none"}
        out, fake = self.run_with(self.reply("end_turn", {"answer": "Hamid top scored.\n\nWell played.", "title": "T", "widgets": [w, {**w, "table": "x"}]}))
        self.assertEqual((out["mode"], out["answer"], len(out["widgets"])), ("ai", "Hamid top scored.\nWell played.", 1))
        self.assertIn("Asad Khan | 40", fake.beta.messages.create.call_args.kwargs["messages"][0]["content"])

    def test_falls_back(self):
        good = {"answer": "x", "title": "", "widgets": []}
        for reply in (self.reply("refusal", good), self.reply("schema_enforcement_failed", good), self.reply("max_tokens", good), RuntimeError("down")):
            self.assertIsNone(self.run_with(reply)[0])

    def test_no_key_and_daily_limit(self):
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": ""}):
            self.assertIsNone(brain.ask("q", MATCH, [], "en", None))
        with mock.patch.object(brain, "DAILY", 1):
            good = self.reply("end_turn", {"answer": "x", "title": "", "widgets": []})
            self.assertIsNotNone(self.run_with(good)[0])
            self.assertIsNone(self.run_with(good)[0])


if __name__ == "__main__":
    unittest.main()
