import re
import subprocess
import sys
from pathlib import Path

# ==========================================
# WORKFLOW FILES
# ==========================================

WORKFLOW_FILES = [
    Path(".github/workflows/ci.yml"),
    Path(".github/workflows/docker-publish.yml"),
]

# ==========================================
# MATCH GITHUB ACTION REFERENCES
# ==========================================

PATTERN = re.compile(
    r"^(\s*uses:\s*)"
    r"([A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+)"
    r"@([^\s#]+)"
    r"([^\n]*)$",
    re.MULTILINE,
)

SHA_PATTERN = re.compile(r"^[a-fA-F0-9]{40}$")

resolved_actions = {}
updated_files = {}


# ==========================================
# RESOLVE TAG TO COMMIT SHA
# ==========================================

def resolve_sha(repository, version):
    key = (repository, version)

    if key in resolved_actions:
        return resolved_actions[key]

    url = f"https://github.com/{repository}.git"

    result = subprocess.run(
        [
            "git",
            "ls-remote",
            "--exit-code",
            url,
            f"refs/tags/{version}",
            f"refs/tags/{version}^{{}}",
        ],
        capture_output=True,
        text=True,
        check=True,
    )

    references = {}

    for line in result.stdout.splitlines():
        sha, ref = line.split()
        references[ref] = sha

    # Prefer the actual commit for annotated tags
    sha = (
        references.get(f"refs/tags/{version}^{{}}")
        or references.get(f"refs/tags/{version}")
    )

    if not sha or not SHA_PATTERN.fullmatch(sha):
        raise RuntimeError(
            f"Cannot resolve {repository}@{version}"
        )

    resolved_actions[key] = sha

    print(f"Resolved: {repository}@{version}")
    print(f"       -> {sha}")

    return sha


# ==========================================
# REPLACE ACTION REFERENCES
# ==========================================

def replace_action(match):
    prefix, action, version, suffix = match.groups()

    # Already pinned
    if SHA_PATTERN.fullmatch(version):
        return match.group(0)

    # Support actions located in repository subdirectories
    repository = "/".join(action.split("/")[:2])

    sha = resolve_sha(repository, version)

    return f"{prefix}{action}@{sha} # {version}"


# ==========================================
# PROCESS WORKFLOW FILES
# ==========================================

try:
    for workflow in WORKFLOW_FILES:
        if not workflow.is_file():
            raise FileNotFoundError(workflow)

        print(f"\nProcessing: {workflow}")

        original = workflow.read_text(encoding="utf-8")

        updated = PATTERN.sub(
            replace_action,
            original,
        )

        updated_files[workflow] = updated

except Exception as error:
    print(f"\nERROR: {error}")
    print("No workflow files were modified.")
    sys.exit(1)


# ==========================================
# SAVE AFTER ALL REFERENCES ARE RESOLVED
# ==========================================

for workflow, content in updated_files.items():
    workflow.write_text(content, encoding="utf-8")
    print(f"\nUpdated: {workflow}")

print("\n==========================================")
print("GitHub Actions SHA pinning completed.")
print(f"Unique actions resolved: {len(resolved_actions)}")
print("==========================================")


