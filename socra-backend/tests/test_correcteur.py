"""Checks for Correcteur score binding and structured learning evidence."""
from __future__ import annotations

import unittest
from unittest.mock import AsyncMock, patch

from agents.correcteur import grade_exercise, _bind_criterion_feedback, _normalize_category, _objective_correction, _parse_numeric_submission
from agents.memoire import _apply_exercise_correction, _ensure_profile_shape


class CorrecteurTests(unittest.TestCase):
    def test_feedback_scores_are_bound_to_saved_rubric(self) -> None:
        bound = _bind_criterion_feedback(
            {
                "criteria": [
                    {"criterion": "Defines the project goal", "score": 2, "comment": "Clear and accurate."},
                    {"criterion": "Explains the manager's responsibility", "points_awarded": 1, "feedback": "Partly explained."},
                ]
            },
            [
                {"criterion": "Defines the project goal", "points": 2},
                {"criterion": "Explains the manager's responsibility", "points": 3},
            ],
        )
        self.assertEqual(bound["criterion_feedback"][1]["possible_points"], 3)
        self.assertEqual(bound["criterion_feedback"][1]["awarded_points"], 1)

    def test_feedback_rejects_points_outside_the_rubric(self) -> None:
        with self.assertRaisesRegex(ValueError, "outside the rubric"):
            _bind_criterion_feedback(
                {"criterion_feedback": [{
                    "criterion": "Defines the project goal",
                    "awarded_points": 5,
                    "feedback": "Good.",
                }]},
                [{"criterion": "Defines the project goal", "points": 2}],
            )

    def test_rejects_fractional_boolean_and_duplicate_marks(self):
        rubric = [{"criterion": "Reasoning", "points": 3}]
        item = {"criterion": "Reasoning", "awarded_points": 2, "feedback": "Good"}
        for invalid in ([{**item, "awarded_points": 2.9}], [{**item, "awarded_points": True}], [item, item]):
            with self.assertRaises(ValueError):
                _bind_criterion_feedback({"criteria": invalid}, rubric)

    def test_private_option_feedback_and_numeric_unit_diagnosis(self):
        rubric = [{"criterion": "Answer", "points": 10}]
        result = _objective_correction({"exercise_type": "multiple_choice", "rubric": rubric, "exercise_data": {
            "choices": [{"id": "A", "text": "Median"}], "correct_choice": "B",
            "choice_reasons": {"A": "The median describes the midpoint."}}}, "A", "en")
        self.assertIn("midpoint", result.overall_feedback)
        result = _objective_correction({"exercise_type": "numerical", "rubric": rubric, "exercise_data": {
            "numeric_expression": "4", "numeric_unit": "ms"}}, "4 s", "en")
        self.assertIn("within tolerance", result.overall_feedback)
        self.assertIn("ms", result.overall_feedback)

    def test_sql_execution_error_is_distinct_from_wrong_result(self):
        exercise = {"exercise_type": "sql", "rubric": [{"criterion": "Query", "points": 10}],
                    "exercise_data": {"sql_setup": ["CREATE TABLE t (n INTEGER)", "INSERT INTO t VALUES (1)"],
                                      "sql_expected_columns": ["n"], "sql_expected_rows": [[1]]}}
        for query, phrase in [("SELECT broken FROM t", "could not run"), ("SELECT n AS v FROM t", "columns"),
                              ("SELECT n FROM t WHERE n = 3", "row count"), ("SELECT n+1 AS n FROM t", "values")]:
            self.assertIn(phrase, _objective_correction(exercise, query, "en").overall_feedback)

    def test_category_alias_normalization(self) -> None:
        self.assertEqual(_normalize_category("fully correct"), "correct")
        self.assertEqual(_normalize_category("misconception"), "conceptual")

    def test_multiple_choice_is_graded_deterministically(self) -> None:
        result = _objective_correction({
            "exercise_type": "multiple_choice",
            "exercise_data": {"choices": [{"id": "A", "text": "Wrong"}, {"id": "B", "text": "Right"}], "correct_choice": "B"},
            "rubric": [{"criterion": "Selects the correct answer", "points": 10}],
        }, "B", "en")
        self.assertEqual(sum(c.awarded_points for c in result.criterion_feedback), 10)
        self.assertEqual(_objective_correction({
            "exercise_type": "multiple_choice",
            "exercise_data": {"choices": [{"id": "A", "text": "Wrong"}, {"id": "B", "text": "Right"}], "correct_choice": "B"},
            "rubric": [{"criterion": "Selects the correct answer", "points": 10}],
        }, "A", "en").error_category, "incomplete")

    def test_numerical_answer_checks_result_tolerance_and_unit(self) -> None:
        exercise = {
            "exercise_type": "numerical",
            "exercise_data": {"numeric_expression": "10 / 4", "numeric_tolerance": "0.01", "numeric_unit": "m"},
            "rubric": [{"criterion": "Calculates the distance", "points": 10}],
        }
        self.assertEqual(_objective_correction(exercise, "2,5 m", "en").criterion_feedback[0].awarded_points, 10)
        self.assertEqual(_objective_correction(exercise, "2.5 cm", "en").criterion_feedback[0].awarded_points, 0)
        self.assertEqual(_parse_numeric_submission("2,5 m")[0], 2.5)

    def test_memoire_records_rubric_evidence_and_mastery(self) -> None:
        profile = _ensure_profile_shape(None, "session-1", "user-1")
        updated = _apply_exercise_correction(
            profile,
            {
                "total_score": 9,
                "max_score": 10,
                "error_category": "partial",
                "hints_used": 1,
                "criterion_feedback": [{"criterion": "Explains role", "awarded_points": 4, "possible_points": 5}],
            },
            {"id": "exercise-1", "concept": "Project manager", "bloom_level": "understand"},
        )
        self.assertIn("Project manager", updated["mastered_concepts"])
        evidence = updated["exercise_performance"][-1]
        self.assertEqual(evidence["total_score"], 9)
        self.assertEqual(evidence["criterion_feedback"][0]["criterion"], "Explains role")


class CodeSubmissionTests(unittest.IsolatedAsyncioTestCase):
    async def test_fenced_and_syntax_invalid_python_get_criterion_grading(self):
        from models.schemas import CorrectionResult
        rubric = [{"criterion": "Algorithm", "points": 6}, {"criterion": "Runnable", "points": 4}]
        for code, valid in [("def double(x):\n    return 2*x", True), ("def double(x)\n    return 2*x", False)]:
            submission = "```python\n" + code + "\n```"
            grade = CorrectionResult(overall_feedback="Algorithm doubles the input.", next_step="Review syntax.",
                error_category="correct" if valid else "partial", criterion_feedback=[
                    {"criterion": item["criterion"], "possible_points": item["points"], "feedback": "Reviewed.",
                     "awarded_points": item["points"] if valid or i == 0 else 0} for i,item in enumerate(rubric)])
            with patch("agents.correcteur._grade_once", AsyncMock(return_value=grade)) as grader:
                result = await grade_exercise({"exercise_record": {"id": "ex", "exercise_type": "code",
                    "rubric": rubric}, "student_answer": submission, "session_id": "s", "user_id": "u", "course_id": "c"})
            self.assertEqual(grader.await_args.kwargs["answer"], code)
            self.assertEqual(bool(grader.await_args.kwargs["state"].get("submission_syntax_issue")), not valid)
            self.assertEqual(result["total_score"], 10 if valid else 6)
            self.assertEqual(result["answer"], submission)


if __name__ == "__main__":
    unittest.main()
