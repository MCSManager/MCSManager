# Tasks

## 1. Daemon enforcement

- [ ] 1.1 Write failing tests for `instance/update` with a guarded Docker payload against stored host and Docker configurations, and for a mixed privileged payload. Implement the single-write guard and acknowledge applied or ignored delegation. Compare stored values only; do not start an instance or run an update command. Verify with `cd daemon && npm test`.
- [ ] 1.2 Write failing persistence tests for a Docker-to-host conversion with the start command omitted, echoed, or explicitly replaced. Implement the conversion guard without changing startup or update execution code. Verify with `cd daemon && npm test`.

## 2. Panel authorization and integration coverage

- [ ] 2.1 Add tests for regular-user field projection with the switch on and off, for admin saves, and for missing acknowledgements from older daemons. Route only delegated settings through the guarded envelope and preserve the existing audit and update-trigger authorization. Verify with `cd panel && npm test`.
- [ ] 2.2 Add real-session coverage in the common `instance`/`docker` suites and replace the existing admin-key delegation check. Read back configs using a real assigned regular user's login and a real administrator's login. Cover a host instance with a conflicting client backend claim, a real Docker config with both host and container update locations, delegation with the switch on/off and no caller type, allowed ordinary edits, and administrator edits. Use inert values and do not execute edited commands. Verify with `cd common && npm test` and targeted rebuilt integration suites.

## 3. Dialogs and operator documentation

- [ ] 3.1 Remove the regular-user update-command editor and ensure the admin dialog does not prefill a Docker startup command on conversion to host. Retain the start/environment editors and preset update trigger for authorized users. Verify with `cd frontend && npm run type-check && npm test`.
- [ ] 3.2 Document the mixed-version restriction and upgrade order, and the need to review settings saved before the fix, alongside existing node upgrade guidance. Check the documented old-node behavior against the compatibility test and verify with `cd panel && npm test`.

## 4. End-to-end verification

- [ ] 4.1 Rebuild common, panel, and daemon; run `cd common && npm run test:integration`. Confirm the new regressions and the existing real Docker and host instance lifecycle suites ran. Run `npm test` in common, panel, daemon, and frontend before marking this task complete.
