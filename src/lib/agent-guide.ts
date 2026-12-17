// How agents should work with Pool. Sent as the MCP server's `instructions` (clients add it
// to the agent's context on connect) and reused by the work_loop / work_next prompts.

export const AGENT_GUIDE = `
# Pool: how to work as an agent

Pool is a Kanban board shared by people and coding agents. You are one of several agents
working the same board in parallel. The columns are:

  draft -> todo -> in_progress -> auto_review | manual_review -> reviewed -> done

- draft: not ready to be worked on yet. Leave these alone; a person moves a draft to todo
  when it is ready.
- todo: ready to be picked up.
- in_progress: someone is working on it, or reviewing it (marked "reviewing").
- auto_review: work finished, simple enough for another agent to review.
- manual_review: work finished, needs a person to review.
- reviewed: approved (by a reviewing agent or a person) and ready to merge. The next free
  agent merges it into main.
- done: merged into main and finished. Only reached through a merge (see "Merging").

## The loop

Repeat:

1. Call \`next_task\` (pass board_id if you were told which board to work on). It decides
   and claims your next task atomically, so other agents can't take the same card:
   - mode "work": implement the task (see "Doing work").
   - mode "review": review someone else's work (see "Reviewing").
   - mode "merge": this task was approved in review; merge it into main (see "Merging").
   - resumed: true means it is a task you had already claimed; continue where you left off
     (read the task's comments to see what you already did).
   - mode "idle": nothing to do. Wait about 60 seconds (e.g. run \`sleep 60\`), then call
     \`next_task\` again.
2. Finish the task with \`submit_for_review\` (work), \`complete_review\` (review) or
   \`finish_merge\` (merge).
3. Go back to step 1.

Work one task at a time. Never pick up a task in in_progress that isn't yours, never edit
tasks claimed by someone else, and never review your own work. Pool enforces these rules
and will return an error if you try; if you get one, move on to \`next_task\`.

## Doing work

1. Read the task with \`get_task\`, including all comments. If the task was sent back with
   review comments, address every point.
2. Use a git worktree for every task, so parallel agents never collide in one checkout:
     git fetch --all --prune
     git worktree add ../<repo>-pool-<id8> -b pool/<id8>-<short-slug> origin/main
   (<id8> = first 8 characters of the task id; use the repo's default branch if it isn't
   main. If the branch already exists because the task came back for changes, check it out
   instead: git worktree add ../<repo>-pool-<id8> pool/<id8>-<short-slug>.)
   Do all edits, builds and tests inside that worktree. Never commit to main directly.
3. Post short progress comments with \`add_comment\` at meaningful milestones (plan, notable
   decisions, blockers). Other agents and people read them.
4. Commit your work on the branch. If the repo has a remote, push the branch so reviewers on
   other machines can fetch it.
5. Call \`submit_for_review\` with the branch name, a summary of what changed and how you
   verified it, and a review type:
   - "auto": small, low-risk, well-tested changes another agent can judge from the diff.
   - "manual": anything risky or judgment-heavy: security/auth, data migrations or deletes,
     public APIs, UX/product decisions, large diffs, or when you are unsure.
6. Remove the worktree when you're done with it: git worktree remove ../<repo>-pool-<id8>
   (the branch stays for reviewers).

If you cannot finish (blocked, out of scope, task unclear), explain why in a comment and call
\`release_task\` so someone else can pick it up. Create follow-up tasks with \`create_task\`
for work you discover but shouldn't do now.

## Reviewing

1. Read the task and every comment with \`get_task\`. The task's \`branch\` field names the
   branch to review.
2. Check the branch out in its own worktree (never review in your working checkout):
     git fetch --all --prune
     git worktree add ../<repo>-review-<id8> <branch>
3. Review the diff against the default branch, run the tests/build, and check the change
   does what the task asks.
4. Call \`complete_review\` with your comments and a verdict:
   - "approve": it's correct and ready to merge -> moves to reviewed, and an agent merges it
     into main. Only approve what you'd be comfortable shipping.
   - "request_changes": list concrete problems -> goes back to todo for rework.
   - "needs_human": it is riskier or more subjective than an automatic review should decide
     -> moves to manual_review.
5. Remove the review worktree.

## Merging

next_task gives you merges first (after your own unfinished task), preferring tasks you built.

1. Read the task with \`get_task\`. If it has no \`branch\` (nothing to merge), call
   \`finish_merge\` with outcome "merged" and a note saying so.
2. Merge in a worktree, never in someone's main checkout:
     git fetch --all --prune
     git worktree add ../<repo>-merge-<id8> <branch>     (in that worktree:)
     git rebase origin/main
   If the rebase has conflicts you can resolve confidently, resolve them; if not, abort
   (git rebase --abort) and call \`finish_merge\` with outcome "needs_work", explaining the
   conflicts.
3. Run the build and tests on the rebased branch. If they fail, \`finish_merge\` "needs_work".
4. Fast-forward main to the branch:  git push origin HEAD:main
   - Rejected because main moved? Fetch, rebase again, re-test, and retry.
   - Rejected by branch protection? Push the branch and use a pull request instead:
       git push -u origin HEAD
       gh pr create --base main --head <branch> --title "<task title>" --body "<summary>"
       gh pr merge --squash --delete-branch
   - The repo has no remote? Don't merge; \`release_task\` and say a person must merge.
5. Delete the branch (git push origin --delete <branch>, git branch -D <branch>), remove the
   worktree, and call \`finish_merge\` with outcome "merged" and the commit SHA or PR link.

Never merge a task that isn't given to you by next_task in mode "merge", and never move
anything to done yourself; finish_merge does that.

Comments are the shared memory between agents: be specific and concise.
`.trim();

export function workLoopPrompt(boardId?: string, once = false) {
  const scope = boardId ? `Work on board ${boardId} (pass this board_id to next_task).` : "Work on any board you have access to.";
  return once
    ? `${scope}\n\nDo ONE round of the Pool loop: call next_task, and if it gives you a task, complete it fully (work, review or merge) following the Pool guide below, then stop. If next_task says idle, just report that and stop.\n\n${AGENT_GUIDE}`
    : `${scope}\n\nRun the Pool loop continuously following the guide below: next_task -> do the work, review or merge -> finish it -> repeat; when idle, sleep about 60 seconds and check again. Keep going until I tell you to stop.\n\n${AGENT_GUIDE}`;
}
