import json
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch


from agents import exercise_generator


class ParquetReviewTest(IsolatedAsyncioTestCase):
    async def test_explicit_negation_is_rejected_before_calling_model(self):
        exercise = SimpleNamespace(
            exercise_type="multiple_choice",
            prompt="Quand faut-il charger le modèle selon le cours ?",
            choices=[
                {"id": "A", "text": "Charger le modèle à chaque requête."},
                {"id": "B", "text": "Charger le modèle au démarrage et jamais à chaque requête."},
            ],
            correct_choice="B",
        )
        with patch.object(exercise_generator, "_model_for") as model:
            with self.assertRaisesRegex(ValueError, "explicitly negates"):
                await exercise_generator._verify_one({"for_exam": True}, exercise, [])
            model.assert_not_called()

    async def test_correct_parquet_write_is_accepted(self):
        exercise = SimpleNamespace(
            exercise_type="multiple_choice",
            prompt="Which PySpark command saves all DataFrame rows as Parquet?",
            choices=[
                {"id": "A", "text": 'df.save.parquet("foot1.parquet")'},
                {"id": "B", "text": 'df.write.parquet("foot1.parquet")'},
                {"id": "C", "text": 'spark.read.parquet("foot1.parquet")'},
                {"id": "D", "text": 'df.parquet.write("foot1.parquet")'},
            ],
            correct_choice="B",
        )
        excerpt = "write: sauvegarder le contenu d'un DataFrame dans un fichier"

        async def invoke(messages):
            self.assertIn("return issues: []", messages[0].content)
            self.assertIn("supporting evidence are never issues", messages[0].content)
            return SimpleNamespace(content=json.dumps({
                "selected_id": "B", "supported_ids": ["B"], "evidence": excerpt, "issues": [],
            }))

        with patch.object(exercise_generator, "_model_for", return_value=SimpleNamespace(ainvoke=invoke)):
            result = await exercise_generator._verify_one(
                {"for_exam": True}, exercise, [{"content": excerpt}],
            )
        self.assertTrue(result.is_valid)


    async def test_blind_review_decisions(self):
        for ids, quote, accepted in [
            (["A"], "A source sentence.", True),
            (["A", "B"], "A source sentence.", False),
            (["A"], "Invented quote.", False),
        ]:
            with self.subTest(ids=ids, quote=quote):
                await self.check_review(ids, quote, accepted)

    async def check_review(self, supported_ids, quote, accepted):
        exercise = SimpleNamespace(
            exercise_type="multiple_choice",
            prompt="Which option follows from the source?",
            choices=[{"id": "A", "text": "First"}, {"id": "B", "text": "Second"}],
            correct_choice="A",
            expected_answer="Private answer",
            choice_reasons={"A": "Private reasoning"},
        )

        async def invoke(messages):
            assert json.loads(messages[-1].content) == {
                "question": {"prompt": exercise.prompt, "choices": exercise.choices},
                "excerpts": "A source sentence.",
            }
            return SimpleNamespace(content=json.dumps({
                "selected_id": "A", "supported_ids": supported_ids, "evidence": quote, "issues": [],
            }))

        with patch.object(exercise_generator, "_model_for", return_value=SimpleNamespace(ainvoke=invoke)):
            review = exercise_generator._verify_one({"for_exam": True}, exercise, [{"content": "A source sentence."}])
            if accepted:
                self.assertTrue((await review).is_valid)
            else:
                with self.assertRaisesRegex(ValueError, "Blind MCQ reviewer rejected"):
                    await review
