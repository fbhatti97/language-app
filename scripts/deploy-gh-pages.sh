#!/usr/bin/env bash
# Build, test and publish dist/ to the gh-pages branch (GitHub Pages 'Deploy from a branch').
# Used while the GitHub token lacks the 'workflow' scope needed to push ci/github-pages-deploy.yml.
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run build
src_dir=$(pwd)
name=$(git config user.name); email=$(git config user.email); rev=$(git rev-parse --short HEAD)
remote=$(git remote get-url origin)
tmp=$(mktemp -d)
cp -R dist/. "$tmp"/
touch "$tmp/.nojekyll"
cd "$tmp"
git init -q -b gh-pages
git add -A
git -c user.name="$name" -c user.email="$email" commit -qm "Deploy $rev"
git push -f "$remote" gh-pages
cd "$src_dir" && rm -rf "$tmp"
echo "Published to gh-pages."
