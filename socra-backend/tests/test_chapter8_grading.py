import json
import unittest

from agents.correcteur import _objective_correction


class ChapterEightGradingTest(unittest.TestCase):
    def test_saved_flask_completions(self):
        exercise = {
            "exercise_type": "code",
            "exercise_data": {
                "code_language": "python", "code_task_mode": "completion",
                "code_expected_answers": ['joblib.load("models/model.pkl")', "modele.predict_proba(X)"],
            },
            "rubric": [{"criterion": "Model loading", "points": 5}, {"criterion": "Prediction", "points": 5}],
        }
        for first, points in [
            ("joblib.load(filename='models/model.pkl')", 5),
            ("joblib.load(filename='other.pkl')", 0),
            ("other.load(filename='models/model.pkl')", 0),
            ("joblib.load(filename='models/model.pkl', mmap_mode='r')", 0),
        ]:
            with self.subTest(first=first):
                answers = json.dumps([first, "(modele.predict_proba(X))"])
                result = _objective_correction(exercise, answers, "fr")
                self.assertEqual([c.awarded_points for c in result.criterion_feedback], [points, 5])
