#!/bin/bash
set -euo pipefail
export LC_ALL=C.UTF-8

usage='usage: check-commits.sh <base> <head> [<pull request title>]'
base="${1:?$usage}"
head="${2:?$usage}"

max_subject_length=50
max_body_line_length=72
types='feat|fix|perf|deps|revert|docs|style|chore|refactor|test|build|ci'
verb_stems='add|fix|updat|remov|chang|improv|refactor|implement|creat|renam|mov|delet|correct|resolv|adjust|replac|introduc'
trailers='Co-Authored-By|Signed-off-by|Claude-Session|Refs|BREAKING[ -]CHANGE'

failed=0
report() {
  printf 'NG: %s\n    %s\n' "$1" "$2"
  failed=1
}

check_subject() {
  local subject="$1"
  if [ "${#subject}" -gt "$max_subject_length" ]; then
    report "$subject" "${#subject} characters, over the limit of $max_subject_length"
  fi
  if ! grep -Eq "^($types)(\([^)]+\))?!?: ." <<< "$subject"; then
    report "$subject" "not '<type>(<scope>): <summary>' with one of $types"
  fi
  if grep -Eiq "^[^:]*: *($verb_stems)(s|es|ed|ing)( |$)" <<< "$subject"; then
    report "$subject" 'the verb is not imperative (add, fix, update, ...)'
  fi
  if [[ "$subject" == *. ]]; then
    report "$subject" 'ends with a period'
  fi
}

subjects=$(git log --no-merges --format=%s "$base..$head")
if [ -z "$subjects" ]; then
  echo "NG: no commits between $base and $head"
  exit 1
fi

while IFS= read -r subject; do
  check_subject "$subject"
done <<< "$subjects"

long_lines=$(git log --no-merges --format=%b "$base..$head" |
  grep -E ".{$((max_body_line_length + 1))}" | grep ' ' | grep -Eiv "^($trailers): " || true)
while IFS= read -r line; do
  [ -z "$line" ] || report "$line" "${#line} characters, over the limit of $max_body_line_length for the body"
done <<< "$long_lines"

if [ "$#" -ge 3 ] && ! grep -Fxq -e "$3" <<< "$subjects"; then
  check_subject "$3"
  report "$3" 'the pull request title is not the subject of one of its commits'
fi

if [ "$failed" -eq 0 ]; then
  echo 'OK: commit messages and pull request title'
fi
exit "$failed"
