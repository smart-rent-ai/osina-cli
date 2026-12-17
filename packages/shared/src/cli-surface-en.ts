/**
 * АНГЛИЙСКИЕ ТЕКСТЫ ТАБЛИЦЫ ДЕЙСТВИЙ — для программы `osina` и ответов сервера
 * ключу (ALL-73, решение заказчика 09.12.2026: язык программы — только английский).
 *
 * Таблица `cli-surface.ts` осталась русской: из неё собираются проектные
 * документы `docs/osina-cli-web-operations.md` и сводка в `docs/osina-cli.md`
 * (проектные документы — на русском), а условия по телу (`when`) и причины
 * «нет» читает логика. Здесь — английская пара каждого текста, который видит
 * человек в терминале или агент: заголовок строки и второго имени, причина
 * «не решение человека», условие и причина подъёма до «настроек» или «решений», обязательство
 * для ключа, «кнопки в вебе нет». Ключ — адрес строки (`МЕТОД путь`), имя
 * второго имени или сам русский текст (тексты причин повторяются у многих строк).
 *
 * Страж `cli-surface-en.test.ts`: у каждой строки таблицы есть английская пара,
 * и в английских текстах нет кириллицы. Новая строка таблицы без пары — страж красный.
 */
import type { CliBodyCondition, CliKeyRoute, CliNo, CliRoute } from "./cli-surface.js"

/** Заголовок строки по адресу `МЕТОД путь`. */
export const CLI_TITLE_EN: Readonly<Record<string, string>> = {
  "POST /api/auth/login": "Sign in with email and password",
  "POST /api/auth/logout": "Sign out",
  "POST /api/auth/refresh": "Extend the browser session",
  "POST /api/auth/welcome": "Set a password from an invitation link",
  "POST /api/auth/password": "Change the password",
  "PUT /api/first-login": "Fill in the first sign-in form",
  "GET /api/session": "Who is signed in to the browser",
  "POST /api/session/login-as/stop": "Leave “sign in as user”",
  "GET /api/me": "Who am I",
  "GET /api/me/form-projects": "Projects created through the first sign-in form",
  "GET /api/cli-keys": "My access keys",
  "GET /api/cli-keys/audit": "Action log of my keys",
  "GET /api/cli-keys/decisions": "Decisions made by my keys since my last visit",
  "POST /api/me/cli-key/revoke": "Revoke the key that made the request (sign out)",
  "POST /api/cli-keys": "Issue an access key",
  "POST /api/cli-keys/:id/revoke": "Revoke an access key",
  "POST /api/cli-keys/revoke-all": "Revoke all access keys",
  "POST /api/cli-login/start": "Start the program's sign-in",
  "POST /api/cli-login/poll": "Ask whether the program's sign-in is confirmed",
  "POST /api/cli-login/lookup": "Show the program's sign-in",
  "POST /api/cli-login/confirm": "Confirm the program's sign-in (issue a key)",
  "POST /api/cli-login/deny": "Decline the program's sign-in",
  "POST /api/cli-login/begin": "Register the start of a one-click sign-in (before the link)",
  "POST /api/cli-login/inspect": "Show where and when a one-click sign-in was started",
  "POST /api/cli-login/approve": "Allow the program's one-click sign-in (issue a key)",
  "POST /api/cli-login/decline": "Decline the program's one-click sign-in",
  "POST /api/cli-login/exchange": "Exchange the authorization code for a key (one-click sign-in)",
  "GET /api/projects": "List projects",
  "GET /api/projects/:id/summary": "Project at a glance",
  "GET /api/tasks/:id/summary": "Task at a glance",
  "GET /api/tasks/:id/attention": "What the task needs from a person (with waiting)",
  "GET /api/task-lookup": "Find a task by the start of its id",
  "POST /api/projects": "Create a project",
  "PATCH /api/projects/:id": "Rename a project or change its description",
  "DELETE /api/projects/:id": "Delete a project",
  "GET /api/projects/:id/merge-queue": "Project PR merge queue",
  "POST /api/projects/:id/workspace/refresh": "Load the code from GitHub again",
  "GET /api/projects/:id/launch-step": "“Launch” step: state",
  "POST /api/projects/:id/launch-step/confirm": "“The project works”: confirm the launch",
  "POST /api/projects/:id/launch-step/decline": "Decline launching the project here",
  "GET /api/projects/:id/launch-suggestion": "Hint on how to launch the project",
  "GET /api/projects/:id/launch-check": "Latest launch test",
  "POST /api/projects/:id/launch-check": "Check the launch",
  "GET /api/projects/:id/launch-check/:checkId": "Launch check by number",
  "POST /api/projects/:id/launch-loop/stop": "Stop automatic launch attempts",
  "POST /api/projects/:id/launch-repair": "Repair the launch (or give the Developer a task)",
  "POST /api/projects/:id/dockerfile-task": "“Add Dockerfile”: start a task",
  "GET /api/projects/:id/integration-branch": "Branch the work merges into",
  "PUT /api/projects/:id/integration-branch": "Choose the branch the work merges into",
  "GET /api/projects/:id/profile": "Project passport",
  "PUT /api/projects/:id/profile": "Save the project passport",
  "POST /api/projects/:id/profile/confirm": "“All correct”: confirm the passport",
  "GET /api/projects/:id/repositories": "Project repositories",
  "POST /api/projects/:id/repositories": "Add a repository",
  "PATCH /api/projects/:id/repositories/:rid": "Change a repository",
  "DELETE /api/projects/:id/repositories/:rid": "Remove a repository from the project",
  "PUT /api/projects/:id/repositories/order": "Change the repository order",
  "POST /api/projects/:id/repositories/:rid/check": "Check access to a repository",
  "PUT /api/projects/:id/repositories/:rid/key": "Set a repository access key",
  "DELETE /api/projects/:id/repositories/:rid/key": "Remove a repository access key",
  "PUT /api/projects/:id/repositories/:rid/aqa": "Autotest commands of a repository (install and test run)",
  "GET /api/projects/:id/programs": "Project programs",
  "POST /api/projects/:id/programs": "Add a program",
  "PATCH /api/projects/:id/programs/:pid": "Change a program",
  "DELETE /api/projects/:id/programs/:pid": "Delete a program",
  "GET /api/projects/:id/programs/scan": "Program analysis: latest result",
  "POST /api/projects/:id/programs/scan": "Analyse the project programs again",
  "POST /api/projects/:id/programs/instruction-ask": "Ask a role about the program check instruction",
  "PUT /api/contracts/:id/programs": "Refine the task programs before Gate 1",
  "POST /api/tasks/:id/program-drift": "Include the program change in the task",
  "GET /api/projects/:id/acceptance/rules": "Acceptance rules",
  "POST /api/projects/:id/acceptance/rules": "Save the acceptance rules",
  "POST /api/projects/:id/acceptance/checks": "Check the acceptance method",
  "GET /api/projects/:id/acceptance/checks/latest": "Latest acceptance method check",
  "GET /api/projects/:id/acceptance/checks/:checkId/screenshot": "Check screenshot",
  "POST /api/projects/:id/acceptance/confirm": "Confirm the acceptance method",
  "PUT /api/projects/:id/acceptance/way-draft": "Acceptance method draft",
  "PUT /api/projects/:id/acceptance/staging-wait": "How long to wait for the test environment",
  "GET /api/projects/:id/acceptance/preview": "Preview setting for the check",
  "PUT /api/projects/:id/acceptance/preview": "Change the preview setting for the check",
  "GET /api/projects/:projectId/acceptance/hints": "Acceptance hints",
  "GET /api/projects/:id/aqa": "Project autotests: on or off",
  "PUT /api/projects/:id/aqa": "Turn project autotests on or off",
  "GET /api/projects/:id/ai-vendor": "The project's AI vendor",
  "PATCH /api/projects/:id/ai-vendor": "Choose the project's AI vendor (Anthropic or OpenAI)",
  "GET /api/projects/:id/check-instruction": "Check instruction",
  "PUT /api/projects/:id/check-instruction/programs/:pid": "Change a program's check instruction",
  "POST /api/projects/:id/check-instruction/confirm": "Confirm the check instruction",
  "GET /api/projects/:id/check-setup": "“Where to check”: settings",
  "POST /api/projects/:id/check-setup/stand": "Save the test environment for the check",
  "POST /api/projects/:id/check-setup/refused": "“This project is not checked”: set or clear",
  "PUT /api/criteria/:id/checker": "Choose who checks a criterion",
  "PUT /api/criteria/:id/check-place": "Choose where to check a criterion",
  "POST /api/criteria/:id/human-check": "Mark a criterion “Matches” (“Does not match” goes as comments when returning the task)",
  "GET /api/criteria/:id/recordings": "Criterion check recordings",
  "GET /api/tasks/:id/coverage": "Criterion autotest coverage",
  "POST /api/tasks/:id/coverage/:criterionId/decision": "Decide what to do with an uncovered criterion",
  "POST /api/tasks/:id/coverage/:criterionId/done": "“Done”: mark a manual action on a criterion",
  "POST /api/tasks/:id/human-checks/reconfirm": "Confirm the earlier manual marks on the new version",
  "POST /api/tasks/:id/qa-seeds": "Confirm that the QA check data exists",
  "GET /api/tasks/:id/test-account": "Task test account",
  "PUT /api/tasks/:id/test-account": "Choose the task test account",
  "POST /api/tasks/:id/external-wait/cancel": "“Do not wait” for the test environment",
  "GET /api/projects/:id/tasks": "Project tasks",
  "POST /api/projects/:id/tasks": "Create a task",
  "GET /api/projects/:id/tasks/start-preview": "What will start from the chosen tasks",
  "POST /api/projects/:id/tasks/start": "Start the chosen tasks",
  "DELETE /api/tasks/:id": "Delete a task",
  "PATCH /api/tasks/:taskId/language": "Task language",
  "POST /api/tasks/:id/split": "Split a task into parts",
  "GET /api/tasks/:id/runs": "Task runs",
  "POST /api/tasks/:id/runs": "Run the task again (retry after a failure)",
  "GET /api/tasks/:taskId/plan": "Task plan",
  "POST /api/tasks/:taskId/plan/consensus": "Discuss the plan by consensus",
  "POST /api/tasks/:id/ask-pm-dev-part": "Ask the Manager to finish the development part",
  "POST /api/tasks/:id/aqa": "Run the task autotests",
  "POST /api/tasks/:id/qa": "Run the QA check again",
  "GET /api/tasks/:id/qa-findings": "Task QA findings",
  "POST /api/tasks/:id/revert": "Revert a task",
  "GET /api/tasks/:id/revert/preview": "What will be reverted",
  "POST /api/tasks/:id/revert/cancel": "Cancel the revert",
  "POST /api/tasks/:id/revert/merged": "Revert what is already merged",
  "POST /api/tasks/:id/revert/close": "Close the task without acceptance during a revert",
  "GET /api/runs": "All runs",
  "GET /api/runs/:id": "Run",
  "DELETE /api/runs/:id": "Delete a run",
  "POST /api/runs/:id/cancel": "Stop a task",
  "POST /api/runs/stop-all": "Stop all work in all my projects",
  "GET /api/runs/:id/messages": "Task feed",
  "POST /api/runs/:id/messages": "Write to the task feed",
  "GET /api/runs/:id/stream": "Live feed for an open page",
  "POST /api/runs/:id/resume": "Service move of a run from gate waiting to “running”",
  "POST /api/runs/:id/revise": "Rework a finished run by comments",
  "GET /api/artifacts/:id/content": "Document from the feed",
  "GET /api/recordings/:id/content": "Check recording",
  "GET /api/tasks/:id/contracts": "Task contract (Gate 1)",
  "POST /api/contracts/:id/approve": "Approve the contract at Gate 1",
  "POST /api/contracts/:id/request-changes": "Send the contract back for changes, with comments",
  "POST /api/contracts/:id/verify": "Verify what is done instead of development",
  "GET /api/tasks/:id/gates": "Task gate state",
  "GET /api/tasks/:id/pull-requests": "Task PRs (Gate 2)",
  "GET /api/tasks/:id/pr-diff": "Task PR changes (files and the diff)",
  "POST /api/pull-requests/:id/gate/2": "Approve a PR at Gate 2",
  "POST /api/pull-requests/:id/merge": "Merge a PR",
  "POST /api/tasks/:id/gate/3": "Approve the check result at Gate 3",
  "POST /api/tasks/:id/check-answers": "Answer the check questions",
  "POST /api/tasks/:id/gate/4": "Gate 4: “Matches”, accept the task",
  "GET /api/tasks/:id/human-review": "“Your check is needed” card",
  "POST /api/tasks/:id/human-review": "“Checked, I accept the task”",
  "POST /api/tasks/:id/verify-now": "Verify without development",
  "POST /api/tasks/:id/verify-close": "Close the task by the check result",
  "POST /api/tasks/:id/close-remaining-prs": "Close the remaining PRs of a closed task",
  "POST /api/tasks/:id/close-previous-round-prs": "Close the previous round PRs",
  "POST /api/conflicts/:id/approve": "Agree with the conflict resolution",
  "POST /api/conflicts/:id/comments": "Return the conflict resolution with comments",
  "POST /api/conflicts/:id/to-developer": "Hand the conflict to the Developer",
  "POST /api/tasks/:id/tests-pr/merge": "Merge the tests PR",
  "POST /api/tasks/:id/tests-pr/close": "Close the tests PR",
  "POST /api/tasks/:id/tests-pr/confirm-test-data": "“This is test data, move it”",
  "POST /api/tasks/:id/tests-pr/rerun": "Run the autotests again",
  "POST /api/tasks/:id/tests-pr/retry-transfer": "Retry moving the tests",
  "POST /api/ssh-requests/:id/decision": "Approve a command on a remote host (SSH)",
  "POST /api/runs/:id/budget-extension": "Extend the task spend cap",
  "POST /api/tasks/:id/lift-call-budget": "Lift the call cap and continue",
  "POST /api/tasks/:id/repo-unpublished": "Keep the unpublished changes in the workspace",
  "GET /api/tasks/:id/triage": "What happened: the failure card",
  "POST /api/tasks/:id/triage": "Investigate the failure",
  "POST /api/tasks/:id/failure-card": "Retry the step after a failure",
  "POST /api/tasks/:id/abandon-fix": "Give up the fix",
  "POST /api/tasks/:id/publish-retry": "Retry publishing",
  "GET /api/projects/:id/preview": "Project preview: state",
  "POST /api/projects/:id/preview": "Start the preview",
  "GET /api/projects/:projectId/files": "Project files",
  "GET /api/projects/:projectId/files/content": "File content",
  "GET /api/projects/:projectId/commits": "Commits",
  "GET /api/projects/:projectId/commits/:sha/diff": "Commit changes",
  "GET /api/projects/:id/worktrees": "Task workspaces",
  "DELETE /api/tasks/:id/worktree": "Remove a task workspace",
  "GET /api/projects/:id/github-token": "Project GitHub key: set or not",
  "PUT /api/projects/:id/github-token": "Set the project GitHub key",
  "DELETE /api/projects/:id/github-token": "Remove the project GitHub key",
  "GET /api/projects/:id/github-ssh-key": "Project GitHub SSH key",
  "PUT /api/projects/:id/github-ssh-key": "Set the project GitHub SSH key",
  "DELETE /api/projects/:id/github-ssh-key": "Remove the project GitHub SSH key",
  "POST /api/projects/:id/github-ssh-key/generate": "Generate a project GitHub SSH key",
  "POST /api/projects/:id/github-ssh-key/check": "Check the project GitHub SSH key",
  "GET /api/projects/:id/github-app": "Project GitHub app",
  "POST /api/projects/:id/github-app/install-url": "Connect the GitHub app (install link)",
  "POST /api/projects/:id/github-app/refresh": "Re-read the GitHub app installation",
  "GET /api/github/app/callback": "Return after installing the GitHub app",
  "POST /api/github/app/webhook": "Messages from GitHub",
  "GET /api/me/github-token": "Personal GitHub key: set or not",
  "PUT /api/me/github-token": "Set a personal GitHub key",
  "DELETE /api/me/github-token": "Remove the personal GitHub key",
  "GET /api/me/github-ssh-key": "Personal GitHub SSH key",
  "PUT /api/me/github-ssh-key": "Set a personal GitHub SSH key",
  "DELETE /api/me/github-ssh-key": "Remove the personal GitHub SSH key",
  "POST /api/me/github-ssh-key/generate": "Generate a personal GitHub SSH key",
  "POST /api/me/github-ssh-key/check": "Check the personal GitHub SSH key",
  "POST /api/me/github-login/start": "Sign in with GitHub: start",
  "POST /api/me/github-login/poll": "Sign in with GitHub: wait for confirmation",
  "DELETE /api/me/github-login/pending": "Sign in with GitHub: cancel the started sign-in",
  "DELETE /api/me/github-login": "Turn off signing in with GitHub",
  "GET /api/me/chatgpt-login": "ChatGPT subscription: is it connected",
  "POST /api/me/chatgpt-login/start": "Connect ChatGPT: start the code sign-in",
  "DELETE /api/me/chatgpt-login/pending": "Connect ChatGPT: cancel the started sign-in",
  "DELETE /api/me/chatgpt-login": "Disconnect ChatGPT",
  "GET /api/projects/:id/linear-key": "Linear key: set or not",
  "PUT /api/projects/:id/linear-key": "Set the Linear key",
  "DELETE /api/projects/:id/linear-key": "Remove the Linear key",
  "POST /api/projects/:id/linear-oauth/start": "Connect Linear with one button (link)",
  "DELETE /api/projects/:id/linear-oauth": "Disconnect Linear",
  "GET /api/linear/oauth/callback": "Return after connecting Linear",
  "GET /api/linear/oauth/open": "Open the Linear connection from the program's link",
  "GET /api/projects/:id/linear-mirror": "“Linear issues move on their own”: state",
  "PUT /api/projects/:id/linear-mirror": "“Linear issues move on their own”: turn on or off",
  "GET /api/projects/:id/jira-key": "Jira key: set or not",
  "PUT /api/projects/:id/jira-key": "Set the Jira key",
  "DELETE /api/projects/:id/jira-key": "Remove the Jira key",
  "GET /api/projects/:id/import/tasks": "Tasks already taken from the tracker",
  "GET /api/projects/:id/import/linear/teams": "Linear teams",
  "GET /api/projects/:id/import/linear/projects": "Linear projects",
  "GET /api/projects/:id/import/linear/issues": "Linear issues to choose from",
  "GET /api/projects/:id/import/jira/teams": "Jira projects",
  "GET /api/projects/:id/import/jira/issues": "Jira issues to choose from",
  "POST /api/projects/:id/import": "Take issues from the tracker",
  "GET /api/projects/:id/ssh-servers": "Project remote hosts (SSH)",
  "POST /api/projects/:id/ssh-servers": "Add a remote host (SSH)",
  "DELETE /api/projects/:id/ssh-servers/:serverId": "Remove a remote host (SSH)",
  "GET /api/projects/:id/mcp-servers": "Project MCP servers",
  "POST /api/projects/:id/mcp-servers": "Add an MCP server",
  "DELETE /api/projects/:id/mcp-servers/:serverId": "Remove an MCP server",
  "POST /api/projects/:id/mcp-servers/:serverId/oauth/start": "Connect an MCP server (link)",
  "DELETE /api/projects/:id/mcp-servers/:serverId/oauth": "Disconnect an MCP server",
  "GET /api/mcp/oauth/callback": "Return after connecting an MCP server",
  "GET /api/projects/:id/claude-key": "Project Claude subscription key: set or not",
  "PUT /api/projects/:id/claude-key": "Set the project Claude subscription key",
  "PATCH /api/projects/:id/claude-key": "Change the project Claude subscription key settings",
  "DELETE /api/projects/:id/claude-key": "Remove the project Claude subscription key",
  "GET /api/projects/:id/claude-key/account": "Whose project subscription key it is and how much is left",
  "GET /api/me/claude-token": "Personal Claude subscription key: set or not",
  "PUT /api/me/claude-token": "Set a personal Claude subscription key",
  "DELETE /api/me/claude-token": "Remove the personal Claude subscription key",
  "GET /api/me/claude-token/account": "Whose personal subscription key it is and how much is left",
  "GET /api/me/openai-key": "Personal OpenAI API key: is it set",
  "PUT /api/me/openai-key": "Set a personal OpenAI API key",
  "DELETE /api/me/openai-key": "Remove the personal OpenAI API key",
  "GET /api/projects/:id/openai-key": "Project OpenAI API key: is it set",
  "PUT /api/projects/:id/openai-key": "Set the project OpenAI API key",
  "DELETE /api/projects/:id/openai-key": "Remove the project OpenAI API key",
  "GET /api/projects/:id/test-accounts": "Project test accounts",
  "POST /api/projects/:id/test-accounts": "Add a test account",
  "PUT /api/projects/:id/test-accounts/:aid": "Change a test account",
  "DELETE /api/projects/:id/test-accounts/:aid": "Delete a test account",
  "GET /api/projects/:id/credentials": "Project access entries (without values)",
  "POST /api/projects/:id/credentials": "Add an access entry",
  "PATCH /api/projects/:id/credentials/:cid": "Change an access entry",
  "DELETE /api/projects/:id/credentials/:cid": "Delete an access entry",
  "POST /api/projects/:id/credentials/:cid/value": "Set an access entry value",
  "GET /api/projects/:id/context": "Project context documents",
  "POST /api/projects/:id/context": "Upload a context document",
  "POST /api/projects/:id/context/:aid/confirm": "Keep a document where something like a secret was found",
  "GET /api/projects/:id/context-sources": "Context sources",
  "POST /api/projects/:id/context-sources": "Connect a context source",
  "POST /api/projects/:id/context-sources/preview": "Look at a source before connecting it",
  "DELETE /api/projects/:id/context-sources/:sid": "Remove a context source",
  "POST /api/projects/:id/context-sources/:sid/preview": "Look at a connected source",
  "POST /api/projects/:id/context-sources/:sid/refresh": "Refresh a context source",
  "PUT /api/projects/:id/context-sources/:sid/selection": "Choose the source pages",
  "PUT /api/projects/:id/context-sources/spec-store": "Where to store specs",
  "GET /api/projects/:id/documents": "Project documents",
  "GET /api/projects/:id/documents/:artifactId": "Project document",
  "POST /api/projects/:id/documents/save": "Save a new document version",
  "DELETE /api/projects/:id/documents/:artifactId": "Delete a document",
  "DELETE /api/projects/:id/documents": "Delete project documents (as a group)",
  "GET /api/projects/:id/attachments": "Project attachments",
  "POST /api/projects/:id/attachments": "Attach a file",
  "GET /api/attachments/:aid/content": "Download an attachment",
  "DELETE /api/attachments/:aid": "Delete an attachment",
  "GET /api/agents": "My custom agents",
  "POST /api/agents": "Create a custom agent",
  "PATCH /api/agents/:id": "Change a custom agent",
  "DELETE /api/agents/:id": "Delete a custom agent",
  "POST /api/agents/:id/skills": "Add a skill to a custom agent",
  "DELETE /api/agents/:id/skills/:skillId": "Remove a custom agent skill",
  "POST /api/agents/:id/mcp-servers": "Connect an MCP server to a custom agent",
  "DELETE /api/agents/:id/mcp-servers/:serverId": "Disconnect a custom agent MCP server",
  "POST /api/agents/:id/mcp-servers/:serverId/oauth/start": "Connect a custom agent MCP server (link)",
  "DELETE /api/agents/:id/mcp-servers/:serverId/oauth": "Turn off a custom agent MCP server sign-in",
  "GET /api/subagents": "Roles and their models",
  "PATCH /api/subagents/:role": "Change a role's model or effort",
  "GET /api/usage": "Spend",
  "GET /api/projects/:id/usage": "Project spend",
  "GET /api/tasks/:id/usage": "Task spend",
  "GET /api/runs/:id/usage": "Run spend",
  "GET /api/config": "Server capabilities (what is on)",
  "GET /api/preferences/language": "Interface language",
  "PUT /api/preferences/language": "Change the interface language",
  "GET /api/preferences/doc-language": "Document language",
  "PUT /api/preferences/doc-language": "Change the document language",
  "GET /api/preferences/ask-dev-questions": "Whether to ask development questions",
  "PUT /api/preferences/ask-dev-questions": "Whether to ask development questions: change",
  "GET /api/admin/overview": "Server overview",
  "GET /api/admin/users": "Users",
  "GET /api/admin/cli-audit": "Key action log of all users",
  "POST /api/admin/users/invite": "Invite a person",
  "DELETE /api/admin/users/:id": "Delete a person",
  "PATCH /api/admin/users/:id/role": "Change a person's role",
  "PATCH /api/admin/users/:id/blocked": "Block or unblock",
  "PATCH /api/admin/users/:id/limit": "A person's spend limit",
  "POST /api/admin/users/:id/recovery-link": "Password reset link",
  "POST /api/admin/users/:id/login-as": "Sign in as user",
  "GET /api/admin/call-budget": "Server call cap",
  "PUT /api/admin/call-budget": "Change the server call cap",
  "GET /api/admin/task-budget": "Spend cap per task",
  "PUT /api/admin/task-budget": "Change the spend cap per task",
  "GET /api/admin/projects/:id/claude-key": "Another project's subscription key: set or not",
  "PUT /api/admin/projects/:id/claude-key": "Set another project's subscription key",
  "PATCH /api/admin/projects/:id/claude-key": "Change another project's subscription key",
  "DELETE /api/admin/projects/:id/claude-key": "Remove another project's subscription key",
  "GET /api/admin/projects/:id/claude-key/account": "Whose subscription key another project has",
  "POST /api/admin/runs/:id/claude-shared-override": "Continue another person's task on the shared server subscription",
  "POST /api/admin/github-app/sync": "Poll all GitHub app installations",
  "GET /api/health": "Is the server alive",
  "POST /api/app-log": "Interface log line",
  "GET /api/diag/rls": "Row access rules diagnostics",
}

/** Заголовок второго имени по имени действия. */
export const CLI_ALIAS_TITLE_EN: Readonly<Record<string, string>> = {
  "task.program-drift.keep": "Keep the program as it was (the change is not part of the task)",
  "task.qa-seeds.skip": "Check without prepared data",
  "task.qa-seeds.report-missing": "Tell QA which data is missing",
  "failure.fix": "Fix by the hint / restart the step with an instruction",
  "task.answer": "Answer the Manager's question",
  "pr.return": "Return a PR with comments",
  "check.return": "Send the QA check result back for changes, with comments",
  "check.decide": "Decide per criterion: approve or send for rework",
  "task.return": "Gate 4: return for rework",
  "task.review.return": "Ask for a fix with my comment",
  "task.review.close": "Close without acceptance",
  "task.ssh-request.deny": "Refuse a command on a remote host (SSH) with an explanation",
  "task.repo-unpublished.discard": "Discard the unpublished changes",
  "failure.to-manager": "Return to the Manager / start the task again",
  "failure.to-developer": "Ask the Developer to investigate the failure",
}

/** «Нет, не решение человека» — по русскому тексту причины. */
const NO_EN: Readonly<Record<string, string>> = {
  "только просмотр": "view only",
  "отзыв своего же ключа ничего не решает за человека": "revoking your own key decides nothing for the person",
  "правка проекта; ничего не принимает за человека": "a project edit; it approves nothing for the person",
  "необратимое удаление проекта вместе со всеми задачами, решениями и настройками: нужны оба права — «настройки» и «решения»; конвейер этого не ждёт":
    "irreversible deletion of the project with all its tasks, decisions and settings: both rights are needed, settings and decisions; the pipeline does not wait for it",
  "запускает работу; результат всё равно пройдёт гейты": "starts work; the result still goes through the gates",
  "остановка ничего не принимает и обратима": "stopping approves nothing and can be undone",
  "настройка; тело несёт mergeAt (gate2/gate4/manual) и conflictApproval (auto/ask) — когда и кто вливает и разрешает конфликты":
    "a setting; the body carries mergeAt (gate2/gate4/manual) and conflictApproval (auto/ask): when and who merges and resolves conflicts",
  "правка проекта; конвейер её не ждёт": "a project edit; the pipeline does not wait for it",
  "запись подключения или секрета; уровень «настройки» — по последствиям, решения конвейер не ждёт":
    "writes a connection or a secret; settings level because of the consequences; the pipeline does not wait for a decision",
  "настройка; меняет, кто проверяет": "a setting; changes who checks",
  "содержание разговора или материалов, а не согласие с результатом": "conversation or material content, not consent to a result",
  "уточняет состав договорённости; сам Гейт 1 остаётся за человеком": "refines the contract scope; Gate 1 itself stays with the person",
  "настройка; меняет, кто и как принимает": "a setting; changes who accepts and how",
  "черновик; в силу вступает только после подтверждения человеком": "a draft; it takes effect only after the person confirms it",
  "настройка; меняет раздел «Приёмка» паспорта": "a setting; changes the passport “Acceptance” section",
  "настройка; меняет, как проверяется работа": "a setting; changes how the work is checked",
  "настройка; меняет, где проверяется работа": "a setting; changes where the work is checked",
  "настройка; меняет, как проверяется": "a setting; changes how it is checked",
  "настройка человека или проекта; конвейер её не ждёт": "a person or project setting; the pipeline does not wait for it",
  "удаляет задачу вместе с прогонами, лентой и карточками решений (строка «принято через Osina CLI» тоже): уровень «решения» — стирает решения человека по задаче; след решений ключом остаётся в журнале ключей":
    "deletes the task with its runs, feed and decision cards (the “decided through Osina CLI” line too): decisions level because it erases the person's decisions on the task; the trace of key decisions stays in the key log",
  "повтор того же шага ничего не принимает за человека; результат пройдёт гейты": "retrying the same step approves nothing for the person; the result goes through the gates",
  "откат только открывает PR отката; влить его — отдельное решение человека («Влить откат», уровень «решения»)": "the revert only opens a revert PR; merging it is a separate human decision (“Merge the revert”, decisions level)",
  "удаляются только завершённые или стоящие на гейте прогоны; вместе с лентой пропадают карточки решений — уровень «решения» (оценка дизайна 08.12, находка 5)":
    "only finished runs or runs at a gate are deleted; decision cards go away with the feed, so decisions level",
  "заново запускает стадию в обход гейтов — меняет, кто решает": "restarts a stage bypassing the gates; changes who decides",
  "просмотр с побочным действием: может поднять превью и продлевает жизнь рабочего места":
    "a view with a side effect: it may start the preview and extends the workspace lifetime",
  "без флагов убирает только безопасное место (всё опубликовано)": "without flags it removes only a safe workspace (everything is published)",
  "необратимое удаление материалов или настроек проекта: уровень «настройки» (ключ выпускается с паролем) по последствиям, конвейер этого не ждёт":
    "irreversible deletion of project materials or settings: settings level (such a key is issued with a password) because of the consequences; the pipeline does not wait for it",
  "необратимое удаление группы документов: уровень «настройки» по последствиям":
    "irreversible deletion of a document group: settings level because of the consequences",
  "настройка своего агента; конвейер её не ждёт": "a setting of a custom agent; the pipeline does not wait for it",
  "только просмотр, но всего стенда — ключ с правом «настройки» (вопрос А-3, вариант Б)":
    "view only, but of the whole server: a key with the settings right",
}

/** Почему поле тела поднимает уровень до «настроек» или «решений». */
const WHY_EN: Readonly<Record<string, string>> = {
  "агент по умолчанию для всех задач проекта — меняет, кто решает, насовсем (правило на будущее; подставляется в задачу только ключу с правом «решения»)":
    "the default custom agent for all project tasks; changes who decides, for good (a rule for the future; it is applied to a task only for a key with the decisions right)",
  "перепривязка репозитория сбрасывает рабочее место проекта": "rebinding the repository resets the project workspace",
  "способ приёмки в паспорте — меняет, кто и как принимает работу": "the acceptance method in the passport; changes who accepts the work and how",
  "согласие платить за задачи через API — решение человека о деньгах; агент не должен давать его за человека":
    "consent to pay for tasks through the API is the person's decision about money; the calling agent must not give it for them",
  "человек подтверждает, что в тексте не пароль; агент не должен ставить эту отметку за него":
    "the person confirms that the text is not a password; the calling agent must not set this mark for them",
  "ветка дополнительного репозитория — куда вливается работа; как ветка проекта, меняет, кто и когда вливает":
    "the additional repository branch the work merges into; like the project branch, it changes who merges and when",
  "проверка версии тестового окружения решает, на какой версии проверяют работу; меняет, как проверяется":
    "the test environment version check decides which version the work is checked on; changes how it is checked",
  "тип программы решает, кто её проверяет — человек или автотесты": "the program type decides who checks it: a person or autotests",
  "запускает выбранного агента мимо ассистента и Гейта 1 — меняет, кто решает": "starts the chosen custom agent bypassing the assistant and Gate 1; changes who decides",
  "пометка «текст пришёл от действия роли» снимает перехват паролей без подтверждения человека (acceptClientOrigin, human-text-guard.ts); агент не должен ставить её за человека":
    "the “text came from a role action” mark lifts password interception without the person's confirmation; the calling agent must not set it for the person",
  "«Починить запуск»: ручка ставит источник «починка запуска» — перехват паролей снят без подтверждения человека, требование пройти шаг «Запуск» не действует":
    "“Repair the launch”: the route sets the “launch repair” source; password interception is lifted without the person's confirmation and the “Launch” step requirement does not apply",
  "запуск выбранного агента в обход ассистента — меняет, кто ведёт работу": "starts the chosen custom agent bypassing the assistant; changes who leads the work",
  "по такому тексту сервер сам запускает конвейер — работа идёт без Менеджера, договорённости и Гейта 1; это обход гейта, решение человека. Слова конвейера в обычной речи не останавливают сообщение: ход ассистента по сообщению ключа без права «решения» идёт без run_pipeline и delegate (второй замок)":
    "with such text the server starts the pipeline itself; the work goes without the Manager, the contract and Gate 1, which bypasses a gate: a human decision. Pipeline words in ordinary speech do not stop a message: the assistant turn on a message from a key without the decisions right runs without run_pipeline and delegate (the second lock)",
  "режим конвейера без Гейта 1 — меняет, кто решает": "a pipeline mode (autopilot or loop: work without the Manager, the contract and Gate 1); changes who decides",
  "выбранный агент мимо ассистента — меняет, кто решает": "the chosen custom agent bypassing the assistant; changes who decides",
  "убирает место с неопубликованной работой — необратимо": "removes a workspace with unpublished work; irreversible",
  "убирает место, на котором держится превью проекта": "removes the workspace the project preview runs on",
  "выключает вопросы о разработке человеку: на них отвечает агент Разработчик — меняет, кто решает":
    "turns off development questions to the person: the Developer role answers them; changes who decides",
}

/** Когда поле тела поднимает уровень (русский текст условия читает и логика — здесь только подпись). */
const WHEN_EN: Readonly<Record<string, string>> = {
  "задано": "set",
  "раздел «Приёмка» меняется": "the “Acceptance” section changes",
  "= true": "= true",
  "есть в теле": "present in the body",
  "задано (в этой ручке поле обязательно — добавление программы на деле всегда требует «настроек»)":
    "set (the field is required by this route, so adding a program always needs the settings right)",
  "= \"role_action\" (любое другое значение сервер считает «человек»)": "= \"role_action\" (the server treats any other value as “person”)",
  "= \"launch-fix\"": "= \"launch-fix\"",
  "текст начинается с /autopilot или /loop (startsPipelineExplicitly; пробелы в начале не мешают)":
    "the text starts with /autopilot or /loop (leading spaces do not matter)",
  "в адресе ?force=1|true": "?force=1|true in the URL",
  "в адресе ?ignorePreview=1|true": "?ignorePreview=1|true in the URL",
  "= false": "= false",
}

/** Обязательство для ключа: что сервер делает для ключа иначе, чем для браузера. */
const KEY_OBLIGATION_EN: Readonly<Record<string, string>> = {
  "С1а: для ключа писать выбор без метки «выбрал человек» (variantBy: \"human\") — как предложение, по образцу черновика роли; после этого строка опускается до «работы»":
    "for a key, the choice is written without the “chosen by a person” mark (variantBy: \"human\"), as a suggestion like a role's draft",
  "С1а: для ключа без права «решения» первый ход ассистента по тексту этой задачи идёт без инструмента run_pipeline и без delegate к собственным агентам человека — слова «автопилот», «pipeline», «loop» в тексте задачи не запускают конвейер в обход Менеджера и Гейта 1":
    "for a key without the decisions right, the assistant's first turn on this task text runs without the run_pipeline tool and without delegating to the person's custom agents: the words “autopilot”, “pipeline”, “loop” in the task text do not start the pipeline bypassing the Manager and Gate 1",
  "С1а: для ключа без права «решения» ход ассистента, который повтор заводит заново по тексту задачи и указанию к повтору, идёт без инструмента run_pipeline и без delegate к собственным агентам человека — слова «автопилот», «pipeline», «loop» в этих текстах не запускают конвейер в обход Менеджера и Гейта 1":
    "for a key without the decisions right, the assistant turn that a retry starts from the task text and the retry instruction runs without the run_pipeline tool and without delegating to the person's custom agents: the words “autopilot”, “pipeline”, “loop” in these texts do not start the pipeline bypassing the Manager and Gate 1",
  "С1а: для ключа без права «решения» ход ассистента по этому сообщению идёт без инструмента run_pipeline и без delegate к собственным агентам человека — агент не запустит конвейер или чужой системный промпт словами в тексте, которые проверка по телу могла не увидеть":
    "for a key without the decisions right, the assistant turn on this message runs without the run_pipeline tool and without delegating to the person's custom agents: the calling agent cannot start the pipeline or another system prompt with words the body check might miss",
  "С1а: для ключа — только файлы, которые отслеживает git; скрытые от git (.env* и подобные) — отказ":
    "for a key, only files tracked by git; files hidden from git (.env* and similar) are refused",
  "С1а: для ключа маскировать args и url серверов — в них бывают токены": "for a key, server args and url are masked: they may contain tokens",
  "С1а: для ключа маскировать args и url серверов MCP агентов — в них бывают токены": "for a key, the args and url of custom agent MCP servers are masked: they may contain tokens",
  "оценка 4, п. 3: ключом PR, не принятый на Гейте 2, вливается только с явным признаком beforeGate2=true в запросе (адрес или тело); без него — 409 gate2-not-approved; браузеру — как было":
    "with a key, a PR not approved at Gate 2 merges only with the explicit beforeGate2=true mark in the request (address or body); without it — 409 gate2-not-approved; the browser works as before",
}

/** «Кнопки в вебе нет, а ключу доступно» — почему. */
const NO_WEB_BUTTON_EN: Readonly<Record<string, string>> = {
  "изменения PR одним ответом для программы, чтобы агент видел их перед Гейтом 2; веб показывает их по коммитам в ленте и ссылкой на GitHub; только чтение своего":
    "the PR changes in one answer for the program, so the agent sees them before Gate 2; the web app shows them commit by commit in the feed and by a link to GitHub; reads only the person's own",
  "поиск задачи по первым 8 знакам номера среди всех своих проектов — для короткого номера в программе; веб открывает задачу по ссылке":
    "finds a task by the first 8 characters of its id among all of the person's projects, for a short id in the program; the web app opens a task by its link",
  "выход программы (`osina logout`): ключ отзывает только сам себя — права уменьшаются, а не растут; в браузере тот же ключ отзывается в «Ключах доступа»":
    "the program's sign-out (`osina logout`): the key revokes only itself, so rights shrink rather than grow; in the browser the same key is revoked in “Access keys”",
  "сводка для программы из того, что веб показывает на странице проекта; только чтение своего":
    "a summary for the program of what the web shows on the project page; reads only your own data",
  "сводка для программы из того, что веб показывает на странице задачи; только чтение своего":
    "a summary for the program of what the web shows on the task page; reads only your own data",
  "«что задаче нужно» — то, что веб показывает карточкой в ленте, одним ответом для программы; только чтение своего":
    "“what the task needs”: what the web shows as a card in the feed, in one response for the program; reads only your own data",
  "итог разбора, который веб показывает в «Программах» из других ручек; только чтение своего":
    "the analysis result the web shows in “Programs” from other routes; reads only your own data",
  "карточка сбоя, которую веб показывает в ленте; только чтение своего": "the failure card the web shows in the feed; reads only your own data",
  "журнал ключей всего стенда нужен администратору при разборе утечки ключа; только чтение, только администратору и только ключом с правом «настройки»":
    "the stand-wide key log an administrator needs when investigating a key leak; read only, administrators only, only with a key that has the settings right",
}

const routeKeyOf = (row: Pick<CliRoute, "method" | "path">): string => `${row.method} ${row.path}`

/** Английский заголовок строки; `name` — второе имя строки, если команда вызвана им. */
export const cliTitleEn = (row: CliRoute, name?: string): string => {
  if (name !== undefined && row.kind === "key" && name !== row.name) {
    const alias = CLI_ALIAS_TITLE_EN[name]
    if (alias !== undefined) return alias
  }
  return CLI_TITLE_EN[routeKeyOf(row)] ?? routeKeyOf(row)
}

/** Английская причина «нет, не решение человека». */
export const cliNoEn = (no: CliNo): string => NO_EN[no.no] ?? ""

/** «Решение человека: …» — английская строка для справки и пробного запуска. */
export const cliHumanDecisionEn = (row: CliKeyRoute): string =>
  row.grant.humanDecision === "yes" ? "yes, this is a human decision" : `no (${cliNoEn(row.grant.humanDecision)})`

export const cliWhyEn = (c: CliBodyCondition): string => WHY_EN[c.why] ?? ""
export const cliWhenEn = (c: CliBodyCondition): string => WHEN_EN[c.when] ?? c.when
export const cliKeyObligationEn = (row: CliKeyRoute): string | undefined =>
  row.keyObligation === undefined ? undefined : (KEY_OBLIGATION_EN[row.keyObligation] ?? "")
export const cliNoWebButtonEn = (row: CliKeyRoute): string | undefined =>
  row.noWebButton === undefined ? undefined : (NO_WEB_BUTTON_EN[row.noWebButton] ?? "")

/** Для стража: все английские тексты, которые нужны строкам таблицы, и чего не хватает. */
export const cliSurfaceEnGaps = (rows: readonly CliRoute[]): readonly string[] => {
  const gaps: string[] = []
  for (const r of rows) {
    if (CLI_TITLE_EN[routeKeyOf(r)] === undefined) gaps.push(`title: ${routeKeyOf(r)}`)
    if (r.kind !== "key") continue
    for (const a of r.aliases) if (CLI_ALIAS_TITLE_EN[a.name] === undefined) gaps.push(`alias: ${a.name}`)
    if (r.grant.humanDecision !== "yes" && NO_EN[r.grant.humanDecision.no] === undefined) gaps.push(`no: ${r.grant.humanDecision.no}`)
    for (const c of r.bodyRaises) {
      if (WHY_EN[c.why] === undefined) gaps.push(`why: ${c.why}`)
      if (WHEN_EN[c.when] === undefined) gaps.push(`when: ${c.when}`)
    }
    if (r.keyObligation !== undefined && KEY_OBLIGATION_EN[r.keyObligation] === undefined) gaps.push(`keyObligation: ${r.keyObligation}`)
    if (r.noWebButton !== undefined && NO_WEB_BUTTON_EN[r.noWebButton] === undefined) gaps.push(`noWebButton: ${r.noWebButton}`)
  }
  return gaps
}

/** Все английские тексты этого файла — для стража кириллицы. */
export const CLI_SURFACE_EN_TEXTS: readonly string[] = [
  ...Object.values(CLI_TITLE_EN),
  ...Object.values(CLI_ALIAS_TITLE_EN),
  ...Object.values(NO_EN),
  ...Object.values(WHY_EN),
  ...Object.values(WHEN_EN),
  ...Object.values(KEY_OBLIGATION_EN),
  ...Object.values(NO_WEB_BUTTON_EN),
]
