#!/usr/bin/env bash
# Netlify "ignore" step. Exit 0 = skip this build, exit 1 = build.
# Skips builds when nothing the site uses has changed, so code-only PRs
# (packages/, docs/, tests) do not trigger a deploy preview.
# On any doubt it builds.

SITE_PATHS="assets/landing netlify.toml scripts/netlify-ignore.sh"

if [ "$CONTEXT" = "deploy-preview" ] || [ "$CONTEXT" = "branch-deploy" ]; then
  git fetch --no-tags --depth=200 origin main >/dev/null 2>&1 || exit 1
  BASE=$(git merge-base FETCH_HEAD HEAD 2>/dev/null) || exit 1
  if git diff --quiet "$BASE" HEAD -- $SITE_PATHS; then
    echo "netlify-ignore: no site changes since main, skipping"
    exit 0
  fi
  exit 1
fi

if [ -n "$CACHED_COMMIT_REF" ] && [ "$CACHED_COMMIT_REF" != "$COMMIT_REF" ]; then
  if git diff --quiet "$CACHED_COMMIT_REF" "$COMMIT_REF" -- $SITE_PATHS; then
    echo "netlify-ignore: no site changes since last deploy, skipping"
    exit 0
  fi
fi
exit 1
