# Codelix OMS: plan and status

Last checked: 2026-11-25. Update this file whenever a step is finished, so any session or account can pick up from here.

## What this project is

Office management for Codelix: CRM, ledger and P&L, projects and tasks, attendance, leave, payroll, chat.

| Part | Where | Stack |
| --- | --- | --- |
| Frontend | `D:\codelix-crm` (GitHub `bhargav-13/codelix-CRM`) | React 19, Vite, Tailwind 4, hosted on Vercel |
| Backend | `C:\Users\bharg\IdeaProjects\codelix-backend` (GitHub `bhargav-13/codelix-backend`) | Java 21, Spring Boot, PostgreSQL + Flyway, to be hosted on Dokploy |
| Office agent | `codelix-backend/office-agent` | PowerShell script that pushes Biomax scans to the API |

The app is moving off Supabase onto the Java backend. The live site still runs the old Supabase version until the steps below are done.

## Verified on 2026-11-25

- Frontend `npm run build`: passes.
- Frontend `npm run lint`: 0 errors, 31 warnings (28 are data loading inside `useEffect`, 3 are fast-refresh export hints).
- Backend `./mvnw test`: 445 tests, 440 passed, 0 failed. The 5 in `AuthFlowIntegrationTest` were skipped because Docker was not running.
- Frontend has no Supabase code left; every page calls the Java API through `src/lib/http.js`.
- Not checked: the frontend and backend running together in a browser.

## Changed on 2026-11-25 (profit and loss), not committed in either repo

- Each money-received entry has a "Count this as revenue" tick. On by default; off by default when the source is Other Income. Backend: `transactions.count_in_profit` (migration V71).
- New entry kinds under "Loan, capital, asset, deposit": money given to staff/others to be returned, that money returned, and GST paid to the government.
- GST paid is a cost only while "Show revenue without GST" is off; otherwise it sits under "Not counted in profit".
- "Retained after all items" now matches the real change in bank and cash (GST held is included; a partner-paid bill and its reimbursement are taken off once).
- Expense categories are dynamic: a "+" next to Category adds one for all partners (settings key `expense_categories`).
- P&L page: GST collected shown as its own "not counted" row, "Money kept after all items" total, and Cash position now shows GST held, money given out, drawings not returned and "Free to spend".
- Existing Other Income entries still count as revenue until each is edited and unticked.
- Not yet tested: saving one of the new entries through the browser.

## Done

- Backend: sign-in, users and access, files, audit, CRM, finance, HR (attendance, leave, payroll, Biomax punches), work (projects, sprints, tasks, time logs), chat. Migrations V1 to V70. All committed and pushed as one commit.
- Frontend: all partner and employee pages rewired to the API, new UI kit, command palette, profile pages.
- Office agent script and its installer.
- Deploy guide for Dokploy (`codelix-backend/DEPLOY.md`).

## Remaining, in order

1. **Commit the frontend.** Done 2026-11-25: branch `feat/java-backend-migration` is pushed (commit `cd00ec2`). Do not merge to `main` yet because Vercel would deploy a frontend whose API is not live. `PLAN.md` and `supabase/RUN_THIS_IN_SUPABASE.sql` were left out because the GitHub repo is public.
   Backend: private repo `bhargav-13/codelix-backend` created and pushed 2026-11-25. `main` is at `fcc801a` and includes the P&L change (migration V71).
   Deploy target: API at `api-oms.codelixitsolutions.com` on Dokploy. The frontend must be served from a `codelixitsolutions.com` subdomain or the sign-in cookie will not work.
2. **Full local run-through.** Start local Postgres and the API, run `npm run dev`, and click through every module as a partner and as an employee. Run `AuthFlowIntegrationTest` with Docker on.
3. **Deploy the backend on Dokploy.** Follow `codelix-backend/DEPLOY.md` steps 0 to 2: domains `api.` and `oms.` on the same parent domain, real secrets, health check green.
4. **Move the data.** Decision 2026-11-25: start fresh, bringing only tasks and projects from Supabase. The 4 running projects and their 5 payments (₹4,09,200, no ledger entries) were imported with `scripts/import-supabase-projects.mjs`. Clients, employees, credentials and past projects are entered by hand. The dump and uploaded files are ready in `codelix-backend/deploy-export/` (git-ignored); re-dump if anything is added locally before the move, then follow `DEPLOY.md` step 3.
5. **Point the frontend at the live API.** Set `VITE_API_URL` in Vercel, remove the old `VITE_SUPABASE_*` variables, merge the branch to `main`.
6. **Install the office agent** on the office PC (`DEPLOY.md` step 4) and enter each employee's device user ID.
7. **Nightly backup cron** on the VPS (`DEPLOY.md` step 5).
8. **Retire Supabase.** After a few days of the new system running: rotate or disable the old keys, change the client passwords that were stored in Credentials, then pause the Supabase project.

## Clean-up, any time

- Replace the template `README.md` with a real one.
- Delete the stray folder `D:codelix-crmsupabase` and the old `supabase/` SQL files once Supabase is retired.
- Remove the three stale worktrees under `.claude/worktrees` and their `claude/*` branches.
- The `UserMenu` chunk is 332 kB; split it if first load feels slow.
