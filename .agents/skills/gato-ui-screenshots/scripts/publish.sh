#!/usr/bin/env bash
set -euo pipefail

pr="${1:?usage: publish.sh <pr-number> <png-dir>}"
dir="${2:?usage: publish.sh <pr-number> <png-dir>}"
branch="ui-screenshots"
marker="<!-- gato-ui-screenshots -->"

repo="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
work="$(mktemp -d)"
trap 'git worktree remove --force "$work" >/dev/null 2>&1 || true' EXIT

if git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
  git fetch origin "$branch"
  git worktree add --detach "$work" "origin/$branch" >/dev/null
else
  git worktree add --detach "$work" HEAD >/dev/null
  git -C "$work" checkout --orphan "$branch" >/dev/null 2>&1
  git -C "$work" rm -rf . >/dev/null 2>&1 || true
fi

mkdir -p "$work/pr-$pr"
cp "$dir"/*.png "$work/pr-$pr/"
git -C "$work" add "pr-$pr"
if ! git -C "$work" diff --cached --quiet; then
  git -C "$work" commit -m "chore: screenshots for pr $pr" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>" >/dev/null
  git -C "$work" push origin "HEAD:refs/heads/$branch"
fi
sha="$(git -C "$work" rev-parse HEAD)"

body="$marker"$'\n'"### UI screenshots"$'\n\n'"| Screen | Light | Dark |"$'\n'"| --- | --- | --- |"$'\n'
for light in "$work/pr-$pr"/*-light.png; do
  base="$(basename "$light" -light.png)"
  [ -f "$work/pr-$pr/$base-dark.png" ] || continue
  url="https://github.com/$repo/blob/$sha/pr-$pr"
  body+="| $base | ![]($url/$base-light.png?raw=true) | ![]($url/$base-dark.png?raw=true) |"$'\n'
done

existing="$(gh api "repos/$repo/issues/$pr/comments" --paginate -q ".[] | select(.body | contains(\"$marker\")) | .id" | head -n1)"
if [ -n "$existing" ]; then
  gh api -X PATCH "repos/$repo/issues/comments/$existing" -f body="$body" -q .html_url
else
  gh api -X POST "repos/$repo/issues/$pr/comments" -f body="$body" -q .html_url
fi
