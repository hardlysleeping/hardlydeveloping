# HardlyDeveloping implementation instructions

Read README.md, docs/HardlyDeveloping-Handoff-v2.md, docs/board.json and docs/progress.md. Begin at HS-001. Follow dependency order. Validate the starter before replacing any behavior. Work one acceptance-tested change at a time and update status and evidence. Planned and partial tickets are open.

- Preserve local-first play, exports and the global portfolio. Bind game rewards to explicit simulation events. Use integer cents and deterministic day updates.
- Favor no-build HTML, CSS and JS, DOM or Canvas for user products. Instantiate working local modules immediately. Generate small missing behavior in the background. Keep the last working build available and handle cancelled or stale jobs. Reserve heavier framework adapters for optional profiles.
- Separate content, trusted gameplay policy, visual renderer and UI theme. Build extensions against narrow contracts. Keep production secrets, clocks, DOM and fetch out of simulation. Provide migrations for save and pack changes.
- Use direct DeepSeek only for approved product generation, revisions and optional evidence review in MVP. Mock every request in tests. Do not trigger real spending, publication or remote writes from automated tests.
- All model output is untrusted. Do not execute guest shell commands or generated projects on the host. Isolate before preview. Never inject a generated artifact into the game document.
- Run npm run check, npm test and npm run build. Run python3 tests/smoke.py for relevant UI or export changes. Add regression tests. Document untested areas, known issues, owner decisions and next ticket in docs/progress.md.

## Team orchestration

Read the team growth section in the handoff and HS-101 through HS-107. Run npm run plan:team to see the proposal policy. Keep live MVP coding at one writer across all projects. Staff should add useful hints, deterministic work capacity and local QA without extra API calls. A roster change is never spending consent. Persona review stays opt-in. Treat the dry-run planner as advisory only. For later specialist execution, enforce caps on the server, separate file ownership, test the merged candidate and commit once. Gate live splits on comparative evidence. Never deploy one paid worker per employee.
