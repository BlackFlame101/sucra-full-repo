"""Find explicitly numbered worksheet questions in indexed text."""
import re


def question_pages(prompt, rows):
    numbers = {int(n) for n in re.findall(r"\bQ\s*(\d{1,3})\b", prompt, re.I)}
    for first, last in re.findall(r"\bQ\s*(\d{1,3})\s*(?:through|to|à|[-–])\s*Q?\s*(\d{1,3})\b", prompt, re.I):
        numbers.update(range(int(first), int(last) + 1))
    if not numbers:
        return []
    return [row for row in rows if numbers.intersection(
        int(n) for n in re.findall(r"(?im)^\s*Q\s*(\d{1,3})\s*[.):-]", row["content"])
    )]
