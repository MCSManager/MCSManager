# Design

## Context

The Panel's `/instance_update` path already checks access to the target instance and builds a low-privilege allowlist; `checkInstanceAdvancedParams` is the part that trusts the requested `processType`. Daemon `instance/update` already resolves the authoritative instance before calling `parameters()`. Separately, `InstanceUpdateAction` treats `docker.updateCommandImage: "HOST"` as a host execution request, including for Docker instances. Do not change that execution selection or task authorization in this change.

## Goals / Non-Goals

**Goals:** Authorize changes at the boundary where the effective configuration is known; preserve ordinary settings saves and their audit trail; avoid additional instance queries or retries per save.

**Non-Goals:** Change the trusted Panel–Daemon authentication model, grant ordinary users access to Docker runtime policy, modify the instance update runner, or infer whether stored command text was legitimate before the upgrade.

## Decisions

1. **Separate delegated fields from the normal config.** In `panel/src/app/routers/instance_operate_router.ts`, compute administrator status from the authenticated caller. Use the existing allowlist for a regular user and never send `startCommand`, `updateCommand`, or `docker` settings in that user's `config`. With `allowChangeCmd` enabled, project only supplied startup command text and Docker environment strings into a new top-level `dockerStartupConfig` on `instance/update`; do not consult or forward the request's `processType`. Administrators continue through the current paths and can edit both commands and the update execution location through their existing interfaces. Do not accept a user-supplied passthrough envelope or role.
2. **Check and apply in one synchronous Daemon operation.** Resolve the instance once inside `daemon/src/routers/Instance_router.ts`. If the request has `dockerStartupConfig`, project its validated fields again, then merge only the allowed keys when `instance.config.processType === "docker"`. An absent field is a no-op; allow explicit clears in the existing settings format. Reject mixed RPC requests that pair the delegated envelope with privileged command, Docker, or backend fields in the main config. Apply the combined configuration in one `parameters()` call. Do not authorize using the Panel's audit read, a new detail RPC, or a list lookup: those would leave a type-change window between verification and persistence. Existing admin-selected Docker configuration remains the isolation boundary.
3. **Acknowledge delegation explicitly.** Return `dockerStartupConfig: "applied"` or `"ignored"` only for requests that include the new envelope. Older daemons read `instanceUuid` and `config` only, so they can apply the ordinary settings but cannot apply guarded fields. When the Panel expected an acknowledgement and gets none, report that delegated changes require a node upgrade, without retrying through the unrestricted config. Use the result of the existing audit wrapper so any ordinary settings saved by an older daemon still get audited. No extra RPC or mismatch handling for ordinary saves without a delegated payload. An `ignored` acknowledgement for a stored host backend preserves the ordinary save result.
4. **Prevent carry-over on backend conversion.** In `Instance.parameters()` detect a transition from a stored Docker configuration to a host-process backend before changing `processType`. Do not reuse the previous startup value when the incoming startup command is absent or would persist the same value; clear it as part of the same mutation. A different administrator-supplied value can be saved with the conversion. This covers legacy UI payloads that echo the full old config, without introducing persisted provenance. In the administrator dialog, clear the prefilled Docker command when converting to host and ask for a host startup command, if needed; the same text can be deliberately configured in a separate administrator save after conversion. Do not alter initial loading or creation or unrelated backend transitions.
5. **Keep the UI aligned with authorization.** `InstanceFundamentalDetail.vue` should no longer offer or submit an update-command field on behalf of a regular user. Keep Docker startup and environment controls behind the existing switch and retain the update trigger in the existing instance controls.

## Risks / Trade-offs

- A legacy daemon cannot enforce the backend conversion guard. Upgrade it before converting an instance with a possibly delegated Docker command. A new Panel never sends new delegated edits in the legacy config, but cannot certify previously saved settings.
- An old Panel may still forward unrestricted config over its trusted legacy RPC. Upgrading Daemon alone is not a fix for installations with an old Panel.
- The setting delegates edits inside the Docker environment selected by the administrator. This is not a change to container mounts, privileges, or the assumptions required for container isolation.
- An old Daemon may save ordinary fields while ignoring the delegated edit. Keep the audit and user-facing outcome honest rather than promising all changes were atomic across versions.

## Migration Plan

1. Upgrade the Panel first; until each Daemon is upgraded, Docker delegation is unavailable on that node while ordinary saves continue.
2. Upgrade Daemons, then review existing startup and update commands against administrator-intended settings before running updates or converting affected instances. There is no safe automatic way to label pre-upgrade stored values as trusted.
3. Avoid reverting to an old Panel while untrusted regular users have settings access; if rollback is unavoidable, disable `allowChangeCmd` first and review existing commands. No data migration is required.
