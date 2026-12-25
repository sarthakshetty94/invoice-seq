#!/usr/bin/env bash
# Creates vinay-tr/invoice-seq on GitHub, pushes, and opens the first issues and release.
# Run once, by hand, with gh logged in as vinay-tr.
set -euo pipefail
cd "$(dirname "$0")"

REPO=vinay-tr/invoice-seq
TAG=v1.0.0

user=$(gh api user --jq .login)
[ "$user" = "vinay-tr" ] || { echo "gh is logged in as $user, not vinay-tr" >&2; exit 1; }
[ "$(git branch --show-current)" = "main" ] || { echo "Not on main" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Uncommitted changes" >&2; exit 1; }
if gh repo view "$REPO" >/dev/null 2>&1; then
  echo "$REPO already exists. Finish the remaining steps by hand" >&2
  exit 1
fi
npm test

gh repo create "$REPO" --public --source . --remote origin --push \
  --description "Gapless, concurrency-safe invoice numbers for Indian GST. SQLite, zero dependencies."
gh repo edit "$REPO" --add-topic invoice --add-topic gst --add-topic india --add-topic sqlite --add-topic nodejs --add-topic cli
gh api --method PUT "repos/$REPO/private-vulnerability-reporting"

node scripts/issues.js | while IFS= read -r issue; do
  field() { ISSUE="$issue" node -p "JSON.parse(process.env.ISSUE).$1"; }
  gh issue create --repo "$REPO" --title "$(field title)" --label "$(field labels)" --body "$(field body)" </dev/null
done

gh release create "$TAG" --repo "$REPO" --target main --title "$TAG" \
  --notes "First release: gapless GST invoice numbers with April-March reset, voids, table 13 report and audit log. See the README."
echo "Done: https://github.com/$REPO"
