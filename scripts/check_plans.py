#!/usr/bin/env python3
"""Validate approved SRS traceability without treating planned tests as passes."""

import csv
import hashlib
import json
import re
import sys
from pathlib import Path


def check(root: Path) -> list[str]:
    folder = root / "docs/planning"
    baseline = json.loads((folder / "srs-baseline.json").read_text())
    pilot = json.loads((folder / "srs-pilot-v0.2.json").read_text())
    manifest = json.loads((folder / "tasks.json").read_text())
    with (folder / "srs-traceability.csv").open(newline="") as source:
        rows = list(csv.DictReader(source))
    errors = []
    legacy_requirements = {item["id"]: item for item in baseline["requirements"]}
    pilot_requirements = {item["id"]: item for item in pilot["requirements"]}
    requirements = legacy_requirements | pilot_requirements
    tasks = {task["id"]: task for task in manifest["tasks"]}
    if len(legacy_requirements) != 73:
        errors.append("SRS baseline must have 73 distinct requirements")
    if sum(item["priority"] == "P0" for item in legacy_requirements.values()) != 60:
        errors.append("SRS baseline must have 60 P0 requirements")
    if sum(item["priority"] == "P1" for item in legacy_requirements.values()) != 13:
        errors.append("SRS baseline must have 13 P1 requirements")
    pilot_priorities = sorted(item["priority"] for item in pilot_requirements.values())
    if len(pilot["requirements"]) != 7 or pilot_priorities != ["P0"] * 6 + ["P1"]:
        errors.append("Pilot SRS must have six Must and one Should requirements")
    if legacy_requirements.keys() & pilot_requirements.keys():
        errors.append("Pilot SRS IDs must not replace legacy requirements")
    if not (root / pilot["source"]).is_file():
        errors.append("Pilot SRS document is missing")
    for key, item in pilot_requirements.items():
        if not item["baseline_ids"] or set(item["baseline_ids"]) - legacy_requirements.keys():
            errors.append(f"{key}: missing or unknown legacy trace IDs")
    if len(tasks) != len(manifest["tasks"]):
        errors.append("Duplicate task IDs")
    if len(rows) != len(requirements) or {row["srs_id"] for row in rows} != set(requirements):
        errors.append("RTM must contain every SRS requirement exactly once")
    source = root / baseline["source"]
    if source.exists() and hashlib.sha256(source.read_bytes()).hexdigest() != baseline["sha256"]:
        errors.append("Original SRS changed: rebaseline through supervisor change control")
    seen_scenarios = set()
    for row in rows:
        key = row["srs_id"]
        original = requirements.get(key)
        if original is None:
            continue
        is_pilot = key in pilot_requirements
        for field in ("priority", "requirement"):
            if row[field] != original[field]:
                errors.append(f"{key}: SRS {field} drift")
        acceptance = (
            f'{original["positive"]} {original["negative"]}'
            if is_pilot else original["acceptance"]
        )
        if row["acceptance"] != acceptance:
            errors.append(f"{key}: SRS acceptance drift")
        pilot_scopes = {"required", "scoped", "optional", "ai-cohort", "local-only", "later"}
        if row["pilot_scope"] not in pilot_scopes or not row["pilot_basis"]:
            errors.append(f"{key}: missing or invalid pilot scope")
        if is_pilot:
            scope = "required" if row["priority"] == "P0" else "optional"
            if row["pilot_scope"] != scope or row["pilot_basis"] != original["prd_id"]:
                errors.append(f"{key}: pilot scope or PRD trace differs from its SRS")
        if row["primary_owner"] != "PRODUCT":
            errors.append(f"{key}: missing or incorrect primary implementation owner")
        if row["priority"] == "P0" or is_pilot:
            task = tasks.get(row["primary_task"])
            owners = [task["id"] for task in tasks.values() if key in task["srs_ids"]]
            if task is None or owners != [row["primary_task"]]:
                errors.append(f"{key}: expected exactly one primary task, found {owners}")
        elif not row["primary_task"].startswith("P1-"):
            errors.append(f"{key}: P1 backlog ownership missing")
        for field in ("supporting_ui", "qa_tasks"):
            if not row[field] or any(task_id not in tasks for task_id in row[field].split(";")):
                errors.append(f"{key}: invalid {field}")
        for field in ("positive_test", "negative_test"):
            scenario = row[field]
            if not scenario or scenario in seen_scenarios:
                errors.append(f"{key}: missing or duplicated scenario ID")
            seen_scenarios.add(scenario)
        if row["test_status"] not in {"planned", "running", "passed", "failed", "blocked", "skipped"}:
            errors.append(f"{key}: invalid test status")
        if row["supervisor_decision"] == "accepted":
            if row["test_status"] != "passed" or not re.fullmatch(r"[0-9a-f]{40}", row["commit_sha"]):
                errors.append(f"{key}: acceptance requires passing evidence on an exact commit")
            if not row["evidence"] or not row["contract_version"] or not row["environment"]:
                errors.append(f"{key}: acceptance evidence is incomplete")
            # AUTH 004 / VID 005 explicitly specify mock behavior, so CI is
            # their proper acceptance environment. Real provider interactions
            # remain mandatory for the other integration requirements.
            if is_pilot or key in {"AUTH 001", "AUTH 003"} or key.startswith("AI ") or (key.startswith("VID ") and key != "VID 005"):
                if "Real-HTTPS" not in row["environment"]:
                    errors.append(f"{key}: mock checks cannot establish real provider acceptance")
    for task in tasks.values():
        if task["status"] not in manifest["task_states"]:
            errors.append(f"{task['id']}: invalid task status")
        if any(dependency not in tasks for dependency in task["depends_on"]):
            errors.append(f"{task['id']}: unknown prerequisite task")
        if task["status"] == "done" and (not task["evidence"] or not task["commit"]):
            errors.append(f"{task['id']}: done requires commit and evidence")
    visited, visiting = set(), set()

    def visit(task_id):
        if task_id in visiting:
            errors.append(f"Task dependency cycle at {task_id}")
            return
        if task_id in visited or task_id not in tasks:
            return
        visiting.add(task_id)
        for dependency in tasks[task_id]["depends_on"]:
            visit(dependency)
        visiting.remove(task_id)
        visited.add(task_id)

    for task_id in tasks:
        visit(task_id)
    scenarios_file = root / "qa/test-cases.json"
    if scenarios_file.exists():
        scenarios = json.loads(scenarios_file.read_text())["scenarios"]
        scenario_ids = [scenario["testId"] for scenario in scenarios]
        if len(scenario_ids) != len(set(scenario_ids)):
            errors.append("QA scenario manifest contains duplicate IDs")
        expected = {
            row[field]: (row["srs_id"], scenario_type)
            for row in rows if row["priority"] == "P0" or row["srs_id"] in pilot_requirements
            for field, scenario_type in (("positive_test", "POS"), ("negative_test", "NEG"))
        }
        if not expected.keys() <= set(scenario_ids):
            errors.append("QA manifest is missing baseline P0 or pilot POS/NEG scenarios")
        for scenario in scenarios:
            requirement = requirements.get(scenario["srsId"])
            if requirement is None or (requirement["priority"] != "P0" and scenario["srsId"] not in pilot_requirements):
                errors.append(f"Unknown baseline P0 or pilot scenario requirement: {scenario['srsId']}")
            expected_scenario = expected.get(scenario["testId"])
            if expected_scenario and (scenario["srsId"], scenario["type"]) != expected_scenario:
                errors.append(f"{scenario['testId']}: scenario requirement or type does not match RTM")
            if expected_scenario and expected_scenario[0] in pilot_requirements:
                key, scenario_type = expected_scenario
                field = "positive" if scenario_type == "POS" else "negative"
                if scenario["acceptanceCriteria"] != pilot_requirements[key][field]:
                    errors.append(f"{scenario['testId']}: pilot criteria differ from SRS")
            if scenario["status"] == "passed" and not scenario.get("evidence"):
                errors.append(f"{scenario['testId']}: scenario pass requires execution evidence")
    return errors


if __name__ == "__main__":
    project = Path(__file__).resolve().parents[1]
    try:
        failures = check(project)
    except (OSError, ValueError, KeyError) as error:
        failures = [str(error)]
    if failures:
        print("Planning traceability FAILED:\n" + "\n".join("- " + item for item in failures), file=sys.stderr)
        sys.exit(1)
    print("Planning traceability OK: 73 legacy requirements and seven pilot requirements. Planned coverage is not implementation acceptance.")
