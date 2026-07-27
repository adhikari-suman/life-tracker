#!/usr/bin/env bash
#
# Clone (or fast-forward-update) every Life Tracker component repository into this workspace.
# Each component is its own repo under the same GitHub owner; this script just lays them out
# side by side so the workspace looks whole.
#
# Usage:
#   ./scripts/bootstrap.sh
#
# Override the owner/scheme (e.g. to use SSH) via REMOTE_BASE:
#   REMOTE_BASE=git@github.com:adhikari-suman ./scripts/bootstrap.sh
#
set -euo pipefail

REMOTE_BASE="${REMOTE_BASE:-https://github.com/adhikari-suman}"

# Only repositories that actually exist. This list used to carry life-tracker-desktop,
# life-tracker-mobile and life-tracker-e2e, none of which have ever been created — so a fresh
# bootstrap ended in three clone failures and a non-zero exit, which is a worse first impression
# than an honest three-repo workspace. Add a component here on the day its repo exists, not on
# the day it is planned.
REPOS=(
  life-tracker-backend
  life-tracker-contracts
  life-tracker-web
)

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for repo in "${REPOS[@]}"; do
  if [ -d "$repo/.git" ]; then
    if git -C "$repo" remote get-url origin >/dev/null 2>&1; then
      echo "==> updating $repo"
      git -C "$repo" pull --ff-only
    else
      echo "==> $repo is present locally with no 'origin' remote — leaving it untouched"
    fi
  else
    echo "==> cloning $repo"
    git clone "$REMOTE_BASE/$repo.git" "$repo"
  fi
done

echo "Done."
