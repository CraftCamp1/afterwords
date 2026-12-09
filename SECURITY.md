# Security policy

## Reporting a problem

Please report security problems privately: on the repository's **Security** tab, choose
**Report a vulnerability**. Don't open an issue, and don't include meeting text, recordings or
API keys in the report.

Say what you found, the version, and how to reproduce it.

## Supported versions

AfterWords has no stable release yet. Only the latest build gets fixes.

## How the app protects your data

- The local service listens only on `127.0.0.1` and answers only requests that carry the token
  the app created when it started.
- API keys are stored in Windows Credential Manager. The app never shows a saved key again and
  never writes one to a log.
- What leaves your PC, and when, is described in [PRIVACY.md](PRIVACY.md).
