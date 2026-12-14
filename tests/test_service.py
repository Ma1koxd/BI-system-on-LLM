import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from httpx import ASGITransport, AsyncClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import analytics
import llm
from app import build_app


class ServiceTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        env = patch.dict(os.environ, {k: "" for k in (
            "LLM_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENAI_BASE_URL", "LLM_BASE_URL")})
        env.start()
        self.addCleanup(env.stop)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / "data.sqlite3"
        app = build_app(self.db)
        await self.enterAsyncContext(app.router.lifespan_context(app))
        self.http = await self.enterAsyncContext(AsyncClient(transport=ASGITransport(app=app),
                                                             base_url="http://test"))

    async def report(self, tool, arguments=None, context=None):
        r = await self.http.post("/api/report", json={"tool": tool, "arguments": arguments or {}, "context": context or {}})
        self.assertEqual(r.status_code, 200, r.text[:250])
        return r.json()

    async def test_all_tools_produce_consistent_json_tables_and_series(self):
        for spec in analytics.TOOLS:
            name = spec["function"]["name"]
            with self.subTest(name=name):
                r = await self.http.post("/api/report", json={"tool": name})
                self.assertEqual(r.status_code, 200, r.text[:250])
                result = r.json()
                self.assertEqual(result["schema_version"], "1.0")
                self.assertEqual(result["tool"], name)
                self.assertTrue(result["series"])
                keys = {c["key"] for c in result["table"]["columns"]}
                self.assertTrue(result["table"]["rows"])
                self.assertTrue(all(set(row) == keys for row in result["table"]["rows"]))
        self.assertEqual((await self.http.get("/")).status_code, 200)
        self.assertEqual((await self.http.get("/api/config")).json(), {"mode": "demo", "model": ""})

    async def test_context_empty_selection_and_reset(self):
        lag = await self.report("plan_shortfalls", {"count": 5}, {})
        self.assertEqual([(r["good"], r["plan"]) for r in lag["table"]["rows"]], [(469, 720), (552, 720)])
        night = await self.report("plan_shortfalls", {"shift": "Ночь"}, lag["filters"])
        self.assertEqual(night["table"]["rows"], [])
        full = await self.report("shift_summary", {k: v for k, v in analytics.DEFAULT_FILTERS.items() if k not in {"tool", "basis"}}, night["filters"])
        self.assertEqual(full["kpis"]["good"], 6658)
        weekly = await self.report("compare_week", {"compare": "week"}, full["filters"])
        self.assertTrue(all(r["previous"] is not None for r in weekly["table"]["rows"]))
        window = await self.report("compare_week", {"count": 42, "compare": "week"}, full["filters"])
        self.assertTrue(any(r["previous"] is None for r in window["table"]["rows"]))

    async def test_threshold_hourly_delta_and_event_reason(self):
        out = await self.report("plan_shortfalls", {"threshold": 25.5}, {})
        self.assertEqual(len(out["table"]["rows"]), 1)
        events = await self.report("downtime_events", {"min": 30}, {})
        rows = events["table"]["rows"]
        self.assertEqual(len(rows), 9)
        self.assertTrue(all(r["down"] > 30 and r["reason"] for r in rows))
        out = await self.report("hourly_output", {"line": "А", "since": "2026-11-17", "until": "2026-11-17", "grain": "hour"}, {})
        rows = out["table"]["rows"]
        self.assertEqual(len(rows), 24)
        self.assertIsNone(rows[0]["hour_change"])
        self.assertEqual(rows[1]["hour_change"], rows[1]["good"] - rows[0]["good"])

    async def test_machine_ranking_sorts_descending_by_selected_metric(self):
        defects = await self.report("machine_ranking", {"top": 10})
        counts = [row["bad"] for row in defects["table"]["rows"]]
        self.assertEqual(counts, sorted(counts, reverse=True))
        self.assertEqual(defects["filters"]["metric"], "defects")
        self.assertEqual(defects["table"]["columns"][1]["key"], "bad")
        self.assertEqual(len(defects["table"]["rows"]), 4)
        self.assertIn("показаны все", " ".join(defects["facts"]))
        quality = await self.report("machine_ranking", {"metric": "quality", "top": 10})
        rates = [row["rate"] for row in quality["table"]["rows"]]
        self.assertEqual(rates, sorted(rates, reverse=True))
        self.assertEqual(quality["table"]["columns"][1]["key"], "rate")

    async def test_selected_defect_uses_total_production_in_both_periods(self):
        filters = {"defect": "Размер"}
        all_defects = await self.report("shift_summary", {"compare": "week"})
        current = await self.report("defect_breakdown", filters)
        weekly = await self.report("compare_week", context=current["filters"])
        row = weekly["table"]["rows"][0]
        self.assertAlmostEqual(row["rate"], 100 * 273 / (6658 + 406))
        self.assertAlmostEqual(weekly["kpis"]["rate"], row["rate"])
        with sqlite3.connect(self.db) as conn:
            size, produced = conn.execute(
                "SELECT SUM(size_bad), SUM(good + bad) FROM production WHERE shift_id BETWEEN 23 AND 27"
            ).fetchone()
        self.assertAlmostEqual(row["previous"], 100 * size / produced)
        self.assertAlmostEqual(sum(item["rate"] for item in
            (await self.report("defect_breakdown"))["table"]["rows"]), all_defects["kpis"]["rate"])
        empty = await self.report("defect_breakdown", {"since": "2030-01-01", "compare": "week"})
        self.assertEqual(empty["table"]["rows"], [])
        self.assertEqual(empty["series"], [])
        self.assertIn("записей нет", empty["summary"])

    async def test_downtime_threshold_matches_across_output_and_keeps_journal(self):
        current = await self.report("downtime_events", {"min": 30})
        weekly = await self.report("compare_week", context=current["filters"])
        for report in (current, weekly):
            self.assertEqual(report["kpis"]["down"], 338)
            self.assertEqual(sum(row["down"] for row in report["table"]["rows"]), 338)
            self.assertEqual(sum(point["actual"] for point in report["series"]), 338)
        self.assertEqual(sum(point["previous"] for point in weekly["series"]), 73)
        self.assertEqual(sum(row["previous"] for row in weekly["table"]["rows"]), 73)
        self.assertIn("Неделей ранее: 73 мин.", weekly["summary"])
        self.assertTrue(all(row["reason"] for row in weekly["table"]["rows"] if row["down"]))
        self.assertTrue(all(row["prior_reason"] for row in weekly["table"]["rows"] if row["previous"]))

    async def test_http_chat_and_clarification_contract(self):
        no_key = await self.http.post("/api/chat", json={"question": "Что с выпуском?"})
        self.assertEqual(no_key.status_code, 503)
        body = {"question": "Покажи выпуск.", "context": {"line": "А"}}
        with patch("llm.run_chat", side_effect=llm.ChatClarification("period")):
            clarification = await self.http.post("/api/chat", json=body)
        self.assertEqual(clarification.status_code, 422)
        self.assertEqual(clarification.json()["clarification"], "period")
        body["clarifications"] = [{"topic": "period", "answer": "За 5 смен"}]
        with patch("llm.run_chat", side_effect=llm.ChatClarification("metric")) as provider:
            response = await self.http.post("/api/chat", json=body)
        self.assertEqual(response.json()["clarification"], "metric")
        self.assertEqual(provider.call_args.args[1], body["question"])
        self.assertEqual(provider.call_args.args[2]["line"], "А")
        self.assertEqual(provider.call_args.kwargs["clarifications"], body["clarifications"])

    async def test_health_checks_the_database(self):
        self.assertEqual((await self.http.get("/api/health")).status_code, 200)
        self.db.unlink()
        self.assertEqual((await self.http.get("/api/health")).status_code, 503)
        self.assertFalse(self.db.exists())

    async def test_invalid_inputs_and_reopen(self):
        analytics.init_db(self.db)
        with sqlite3.connect(self.db) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM production").fetchone()[0], 2016)
        conn.close()
        for request in ({"tool": "execute_sql"}, {"tool": "shift_summary", "arguments": {"machine": "S-999"}},
                        {"tool": "shift_summary", "arguments": {"since": "2026-02-30"}},
                        {"tool": "plan_shortfalls", "arguments": {"threshold": "25"}}):
            response = await self.http.post("/api/report", json=request)
            self.assertEqual(response.status_code, 422)
            self.assertIn("error", response.json())


if __name__ == "__main__":
    unittest.main()
