# Continuous integration

## What CI runs

[ci.yml](../.github/workflows/ci.yml) runs on every push to `main` and every pull request:

| Job | What it checks |
| :- | :- |
| Lint | ESLint (`npm run lint`) on every `.mjs` file. |
| ubuntu-latest, Node 22 and 24, JHipster 9.5.0 | Static checks (`npm run check`), unit tests, then every test against the real generator. |
| windows-latest, Node 24, JHipster 9.5.0 | The same, for Windows paths and shells in the hooks and the installer. |
| ubuntu-latest, Node 24, JHipster 10.0.0-beta.0 | The same, against the next major, to catch breaking changes early. |

The workflow token is read-only and actions are pinned by commit SHA. [Dependabot](../.github/dependabot.yml) opens a weekly pull request to update the pinned actions and the dev tools.

Pull requests from forks wait until a maintainer clicks **Approve and run workflows** on the pull request. Approve once you have checked that the pull request does not change `.github/`, or that the change is safe.

## Branch protection

CI only protects `main` if a pull request can't be merged while it fails. Set this up once, as a repository admin, in **Settings → Rules → Rulesets → New ruleset → New branch ruleset**:

1. Name it `main`, set **Enforcement status** to **Active**, and add the default branch as a target.
2. Turn on **Restrict deletions** and **Block force pushes**.
3. Turn on **Require a pull request before merging**. With a single maintainer, leave the required approvals at 0, or nobody can merge their own pull requests.
4. Turn on **Require status checks to pass**, tick **Require branches to be up to date before merging**, and add these checks (they appear in the list once CI has run on a pull request):
   - `Lint`
   - `ubuntu-latest, Node 22, JHipster 9.5.0`
   - `ubuntu-latest, Node 24, JHipster 9.5.0`
   - `windows-latest, Node 24, JHipster 9.5.0`
   - `ubuntu-latest, Node 24, JHipster 10.0.0-beta.0`
5. Save. Admins can still bypass it if they add themselves to the **Bypass list**; leave the list empty to hold everyone to it.

### Release tags

Users pin installs to release tags, so a tag must never move once it is pushed. Add a second ruleset in **Settings → Rules → Rulesets → New ruleset → New tag ruleset**:

1. Name it `releases`, set **Enforcement status** to **Active**.
2. Under **Targets**, add a target by pattern: `v*`.
3. Turn on **Restrict updates**, **Restrict deletions** and **Block force pushes**. Leave creations allowed, or the release steps in [RELEASING.md](RELEASING.md) can't push a new tag.
4. Save.

When the matrix changes (a new JHipster or Node version), update the required checks in the same pull request, or merges block on a check that no longer runs.
