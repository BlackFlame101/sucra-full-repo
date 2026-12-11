"""Static checks for runnable PySpark examples. Never execute generated code."""
import ast
import re


def spark_code_issues(code):
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return [f"Python syntax error on line {exc.lineno}: {exc.msg}"]
    issues = []
    functions = {"F"}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module == "pyspark.sql":
            functions.update(alias.asname or alias.name for alias in node.names if alias.name == "functions")
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
            continue
        if (node.func.attr == "op_sub" and isinstance(node.func.value, ast.Name)
                and node.func.value.id in functions):
            issues.append("Replace PySpark functions.op_sub with ordinary column subtraction.")
        if node.func.attr == "explain":
            for keyword in node.keywords:
                if keyword.arg == "truncate":
                    issues.append("Remove truncate from explain(); it belongs on show().")
                if keyword.arg == "mode" and isinstance(keyword.value, ast.Constant) and keyword.value.value == "physical":
                    issues.append("Use explain() or explain(mode='simple') for the physical plan.")
    return list(dict.fromkeys(issues))


def check_spark_sections(payload):
    issues = []
    for section in payload["sections"]:
        code = section.get("code", "").strip()
        if code and section.get("code_language", "").lower() in {"", "py", "python", "pyspark"}:
            issues.extend(spark_code_issues(code))
    for code in re.findall(r"(?ms)^ *```(?:python|py|pyspark) *\n(.*?)^ *```", payload.get("course_example", "")):
        issues.extend(spark_code_issues(code))
    return list(dict.fromkeys(issues))
