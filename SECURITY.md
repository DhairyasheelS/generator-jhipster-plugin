# Security policy

## Supported versions

Fixes go into the latest [release](https://github.com/avdev4j/generator-jhipster-plugin/releases) only. Update when a new one is out.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability.

Report it privately through GitHub instead: on the repository's **Security** tab, choose **Report a vulnerability**. Include what an attacker controls (a cloned repository, a file in the project, an environment variable), the steps to reproduce, and what happens. A proof of concept that only writes a marker file is enough.

You should get an answer within a week. Once a fix is ready, it is released and the advisory is published with credit to you, unless you prefer otherwise.

## What counts

The plugin runs on the user's machine, inside a coding agent's session. Its hooks run automatically, without the user's approval, so these are in scope:

- a hook that runs code from the project or the workspace, or follows a path out of it;
- project content (`.yo-rc.json`, `.jhipster/`, file names) that ends up in the agent's context as anything other than data;
- a way for the helper (`scripts/jh.mjs`) or the installer to write or delete files outside what its command names;
- secrets from the project leaking into an exported JDL or a temp folder.

The guards on generator-owned files and destructive commands protect against an agent's mistakes, not against an agent that sets out to get around them. A new way around a guard is welcome as a normal issue or pull request. See [docs/DESIGN.md](docs/DESIGN.md) for how the guards work.

Vulnerabilities in generator-jhipster itself go to the [JHipster project](https://github.com/jhipster/generator-jhipster/security).
