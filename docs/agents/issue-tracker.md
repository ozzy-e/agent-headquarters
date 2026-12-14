# Issue tracker: GitHub

Use `gh` for issues and specs. Before filing the first issue in a session,
run `gh repo view --json nameWithOwner`. If the target is not
`ozzy-e/agent-headquarters`, confirm it with the user before writing.

**PRs as a request surface: no.**

## Issues

- Publish: `gh issue create --title "..." --body-file -` with a heredoc.
- Fetch: `gh issue view <n> --json number,title,body,labels,comments`.
- List: `gh issue list --state open`; filter with `--label` as needed.
- Label: `gh issue edit <n> --add-label "..."` or `--remove-label "..."`.
- Explain with `gh issue comment <n> --body "..."` before `gh issue close <n>`.

## Relationships

Use `gh issue create --parent <parent> --blocked-by <n>,<n>` where relevant.
For existing issues, use `gh issue edit <parent> --add-sub-issue <child>`
and `gh issue edit <child> --add-blocked-by <blocker>`.
A ticket is ready only when all blockers are closed. If native relationships
are unavailable, put `Part of #<parent>` and `Blocked by: #<n>` atop the body.

## Wayfinding

Use one `wayfinder:map` issue and label its children `wayfinder:<type>`
(research, prototype, grilling, or task). Claim the first open, unassigned,
unblocked child in map order with `gh issue edit <n> --add-assignee @me`.
Comment with the answer, close the child, then link and summarize the
decision under `## Decisions so far` on the map.
