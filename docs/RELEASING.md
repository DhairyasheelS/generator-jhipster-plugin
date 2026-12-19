# Releasing

Releases are Git tags. Agents install the plugin from the repository (marketplace, `npx github:…`), so a tag is what users pin to. The same tag can also be published to npm, off by default (see [npm](#npm)).

## Steps

1. Pick the version, following [semver](https://semver.org): a new skill, command or hook is a minor bump, a fix is a patch.
2. Set it everywhere in one commit: `package.json`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.codex-plugin/plugin.json`, `.cursor-plugin/plugin.json` and `.antigravity-plugin/plugin.json`. `npm run check` fails if any of them differ.
3. Merge that commit to `main` through a pull request, as usual.
4. Tag the merge commit and push the tag:

   ```bash
   git checkout main && git pull
   git tag v0.3.0
   git push origin v0.3.0
   ```

The [Release workflow](../.github/workflows/release.yml) then checks that the tag matches every manifest, runs the static checks and unit tests, and creates the GitHub release with notes generated from the merged pull requests. A tag with a suffix, such as `v0.3.0-rc.1`, is published as a pre-release.

Never move or delete a tag once it is pushed: users pin their installs to it ([Pin a release](INSTALL.md#pin-a-release)). To fix a release, publish a new patch version. The tag ruleset in [CI.md](CI.md#release-tags) enforces this.

## npm

The Release workflow has an `npm` job that publishes the tag to npm with a [provenance statement](https://docs.npmjs.com/generating-provenance-statements), which links the package to the workflow run that built it. Users can then run a fixed version, `npx generator-jhipster-plugin@0.4.0`, instead of a GitHub repository that follows `main`. Pre-release tags are published under the `next` dist-tag.

The job only runs when the repository variable `NPM_PUBLISH` is `true`. To turn it on, once:

1. Create a granular access token on npmjs.com that can publish, and add it as the repository secret `NPM_TOKEN`. npm can only trust a workflow for a package that exists, so the first release needs the token.
2. Set the repository variable `NPM_PUBLISH` to `true` (**Settings → Secrets and variables → Actions → Variables**), and release as above.
3. After that first publish, on the package's page on npmjs.com, add a trusted publisher: GitHub Actions, this repository, workflow `release.yml`. Then delete the `NPM_TOKEN` secret and the token: later releases authenticate with the workflow's OIDC identity, and no long-lived token is left to leak.

To stop publishing, set `NPM_PUBLISH` to anything else. A published version can't be replaced, so a broken one is fixed by publishing the next patch version.

## Pull request titles

The release notes list pull request titles, so write them for users: say what changes for them, not how.
