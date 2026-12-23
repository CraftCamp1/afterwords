# Security policy

## Reporting a problem

Please report security problems privately: on the repository's **Security** tab, choose
**Report a vulnerability**. Don't open an issue, and don't include meeting text, recordings or
API keys in the report.

Say what you found, the version, and how to reproduce it. You get a first answer within a week;
the fix and the advisory are published together.

## Supported versions

Only the latest release gets fixes. A fix ships as a new release, so update by installing the newest
installer from the [releases page](https://github.com/miapb/afterwords/releases).

## Checking a download

Installers are only published on this repository's releases page. Each one is built by GitHub Actions
from the tagged code, with its SHA-256 in `SHA256SUMS.txt` and a build attestation; the README
explains how to check both. The installer is not code signed yet. Don't run an AfterWords installer
from anywhere else.

## How the app protects your data

- The local service listens only on `127.0.0.1` and answers only requests that carry the token
  the app created when it started.
- API keys are stored in Windows Credential Manager, or on Linux in the desktop's password store. The app never shows a saved key again and
  never writes one to a log.
- What leaves your PC, and when, is described in [PRIVACY.md](PRIVACY.md).
