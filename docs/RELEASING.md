# Releasing

Releases are Git tags. Agents install the plugin from the repository (marketplace, `npx github:…`), so a tag is what users pin to; there is no npm package yet.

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

## Pull request titles

The release notes list pull request titles, so write them for users: say what changes for them, not how.
