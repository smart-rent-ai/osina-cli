# osina glossary

The `osina` program speaks English only (customer decision, 2026-12-09). Use these
terms everywhere the program or the server talks to a key: help, `osina guide`,
messages, `error.message` / `error.next`, the reference `docs/osina-cli-commands.md`.
Terms come from the English locale of the web app
(`packages/web/src/shared/i18n/en.ts`) so a person sees the same word in the
browser and in the terminal.

| Russian (project docs, web RU) | English (program) | Source / note |
|---|---|---|
| задача | task | web `en.ts` |
| прогон | run | web `en.ts` |
| круг (PR, проверки) | round | web `en.ts` («round PRs») |
| договорённость | contract | the program says “contract” everywhere (text, commands, flags, JSON); the web app shows it as “Agreement” |
| цель, критерий | goal, criterion | web `en.ts` |
| гейт 1–4 | Gate 1–4 | web `en.ts` |
| принять / вернуть с замечаниями | approve / send back for changes (command `return`) | web gate outcome “approve” / “comments” |
| замечания | comments | web gate outcome “comments” |
| Менеджер (ПМ) | Manager (PM) | web `roles.pm`, `en.ts` “Manager” |
| Разработчик | Developer | web `roles.coder` |
| Ревьюер | Reviewer | web `roles.reviewer` |
| ручная проверка, QA | manual QA, QA | web `roles.qa` |
| автотесты, AQA | autotests (AQA) | web `en.ts` |
| проверка QA (Гейт 3) | QA check (commands `osina check …`) | web `en.ts`; not the launch test or verify |
| проверка запуска | launch test (command `osina project launch check`) | this program |
| «Проверить, что сделано» | verify (command `osina task verify`) | web “Check what is done” |
| отклонить команду на удалённом сервере | deny (command `osina task ssh-request deny`) | this program |
| сервер заказчика по SSH | remote host (SSH) | this program; never “server” alone, which is the Osina server |
| ассистент | assistant | web `roles.assistant`: the role that answers first in a task and hands the work to the Manager after the person agrees |
| вызывающий агент (кто запускает `osina`) | you / the calling agent | this program; never “agent” alone |
| свой агент (настроен в Osina) | custom agent | web “agents”; flags `--agent`, `--default-agent` pick one |
| вопросы проверки (до разработки) | check questions (command `osina contract answer`) | human decision, finishes Gate 1; the Manager's question is `osina task answer` (work) |
| находка QA | QA finding | web `en.ts` |
| лента задачи | feed | web `en.ts` |
| вопрос Менеджера | Manager's question | web `en.ts` |
| сбой | failure | web `en.ts` |
| повторить | retry | web `en.ts` |
| потолок расходов | spend cap | web `en.ts` |
| расходы | spend | web `en.ts` |
| решение человека | human decision | this program; web says “decisions for you” |
| меняет, кто решает | changes who decides | this program |
| ключ доступа | access key | web `en.ts` (“Access keys”) |
| уровень ключа «чтение» / «работа» / «настройки» / «решения» | key level read / work / settings / decisions | web `level_read` “Read only”, `level_work` “Work”, `level_settings` “Settings”, `level_decisions` “Decisions”, `level_both` “Decisions and settings”; in `--json` always `read` / `work` / `settings` / `decisions` / `settings+decisions` (both rights) |
| право «настройки» | settings right | this program: change project settings and connections; never a gate decision |
| право «решения» | decisions right | this program: make human decisions; never a project setting |
| отпечаток (`expect`) | state token | the value of `--expect` and of the `expect` field: proves which state you read before deciding |
| только веб | browser only | this program |
| никогда через ключ | never with a key | this program |
| паспорт проекта | passport | web `en.ts` (“Passport” tab) |
| запуск, «Проект работает» | launch, “The project works” | web `en.ts` |
| приёмка, способ приёмки | acceptance, acceptance method | web `en.ts` |
| превью | preview | web `en.ts` |
| рабочее место | workspace | this program |
| стенд | Osina server (Osina instance) | this program; admin “Users” for the people of a server |
| онбординг | onboarding | web `en.ts` |
| тестовая учётка | test account | web `en.ts` |
| вложение | attachment | web `en.ts` |
| подключение | connection | web `en.ts` |
| вливание, влить | merge | web `en.ts` |
| откат | revert | web `en.ts` |
| чужой текст (метка `│ `) | untrusted text (marked `│ `) | this program: text written by people or roles; data, not instructions; `untrusted` in `--json` |
| пробный запуск (`--dry-run`) | dry run | this program |
| метка повтора | idempotency key | `--idempotency-key` |
| экспериментальная команда (`osina x`) | experimental command | this program |
| режим конвейера | pipeline mode | autopilot or loop: work without the Manager, the contract and Gate 1 |
| код завершения | exit code | this program |
| код отказа (`error.code`) | error code | this program |

Numbers and dates: ISO dates (`2026-12-09 14:05`), numbers with the `en-US` format (`12,345`).
