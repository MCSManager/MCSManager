# Proposal

## Why

The low-privilege instance settings endpoint delegates command editing based on a backend type supplied by the caller. Even a real Docker instance can have a host-side update command, so checking its stored type alone does not make update-command editing safe.

## What Changes

- Keep editing update commands and their execution location administrator-only. Keep assigned users' existing ability to trigger an administrator-configured update.
- Preserve the `allowChangeCmd` delegation for Docker startup commands and Docker environment variables. The daemon must enforce it using the instance's stored backend when applying changes; the caller's backend claim is not authoritative.
- Prevent a retained Docker startup command from automatically becoming a host startup command when an administrator changes the backend.
- Keep ordinary settings saves and administrator saves usable during rolling upgrades. Never send delegated fields through the legacy unrestricted update contract.
- Remove the update-command editor from the regular-user settings dialog. No change to TLS, self-update, or Docker isolation policies.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `instance-management`: Separate update triggering from command configuration, enforce Docker-only delegation at the persistence boundary, and define backend conversion and mixed-version behavior.

## Impact

- Panel authorization for `PUT /api/protected_instance/instance_update`, the authenticated Panel–Daemon `instance/update` exchange, and Daemon persistence of instance settings.
- Instance settings dialogs and defensive regression tests for real assigned-user and administrator sessions. No new dependencies or storage schema.
