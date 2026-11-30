# Spec Delta

## MODIFIED Requirements

### Requirement: Privilege Separation for Instance Configuration

The panel SHALL restrict regular users to the existing low-privilege configuration allowlist. Editing the update command or its execution location SHALL be administrator-only. The daemon SHALL apply delegated startup commands and Docker environment changes only to a stored Docker instance, and the panel SHALL delegate them only when `allowChangeCmd` is enabled. The system SHALL NOT use a caller-supplied backend type to grant these permissions.

#### Scenario: Backend claim is taken from the request body

- **WHEN** an assigned regular user includes a Docker backend claim in a request for a host-process instance
- **THEN** the claim does not grant command or Docker environment editing permission and the stored backend is unchanged

#### Scenario: Administrator-only fields are stripped for non-administrators

- **WHEN** a regular user submits changes to the nickname, expiry, workspace, run-as user, Java runtime, or tags
- **THEN** those fields are ignored and the corresponding stored values are unchanged

#### Scenario: Tag count and length are bounded

- **WHEN** an administrative tag update carries more than 6 tags or a tag longer than 20 characters
- **THEN** the update is rejected

#### Scenario: Regular user cannot change start command

- **WHEN** an assigned regular user submits a startup command or Docker environment edit for a host-process instance, even with `allowChangeCmd` enabled
- **THEN** the stored startup command and Docker environment are unchanged, and permitted low-privilege fields in the request can still be saved

#### Scenario: Docker command change honors the switch

- **WHEN** an assigned regular user edits the startup command or Docker environment of a stored Docker instance with `allowChangeCmd` enabled
- **THEN** a supporting daemon applies the allowed fields even if the request omits the backend type
- **AND** with the switch disabled those fields remain unchanged

#### Scenario: Docker delegation does not include update commands

- **WHEN** an assigned regular user submits an update command or a change to its execution location for a Docker instance, regardless of the switch or current update execution location
- **THEN** neither value changes
- **AND** the existing authorization to trigger an administrator-configured update is unchanged

#### Scenario: Administrator can configure commands regardless of the switch

- **WHEN** an administrator saves an authorized startup command, update command, or update execution location
- **THEN** the applicable settings are persisted regardless of `allowChangeCmd`, subject to the backend conversion rule and existing validation

#### Scenario: Docker startup command does not carry over to the host

- **WHEN** an administrator changes a stored Docker instance to a host-process backend
- **THEN** the previous Docker startup command is cleared unless the administrator supplies a different startup command in that update

#### Scenario: Older daemon fails closed for delegation

- **WHEN** an upgraded panel sends a delegated edit to a daemon that does not support guarded Docker startup settings
- **THEN** the protected fields remain unchanged, ordinary settings saves remain available, and the panel does not report the delegated edit as applied
