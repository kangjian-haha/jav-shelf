---
name: jav-shelf-release
description: Release workflow for JAV Shelf desktop app (Windows NSIS installer via GitHub Actions, without portable or macOS builds). Use when the user asks to release a new version, bump version, tag and push for GitHub build, publish Windows installer, or says "发版", "发布新版本", "打tag发版", "更新版本号并推送".
---

# JAV Shelf Release

Automate version bumping, pre-release verification, and GitHub Tag pushing for JAV Shelf so GitHub Actions builds and publishes the Windows (NSIS x64) installer to GitHub Releases without portable or macOS builds.

## When to Use

- User asks to release a new version of JAV Shelf ("发版", "发布新版本", "打包发版", "发个新版").
- User asks to bump the version, commit, tag `vX.Y.Z`, and push to trigger GitHub Actions builds.
- User asks to publish the Windows installer to GitHub Releases.

## Steps

1. Inspect repository status and release history:
   - Check `package.json` for the current `version`.
   - Check `git status` and recent commits since the latest `v*` tag to summarize changes.

2. Determine the target SemVer version (`X.Y.Z`):
   - Use the version explicitly requested by the user if given.
   - Otherwise pick a sensible increment (`patch` for bug fixes, `minor` for new features) and state it clearly before tagging if ambiguous.

3. Verify packaging and CI configuration before releasing:
   - Confirm `electron-builder.yml` targets `win` (`nsis`, `x64`), has `publish` configured for `kangjian-haha/jav-shelf`, and contains no `portable` target.
   - Confirm `.github/workflows/build-windows.yml` runs only `build-windows` (`npm run dist:win`, uploading `release/*.exe`, `release/*.blockmap`, `release/latest.yml`) and publishes it in `publish-release` on `v*` tags (macOS build disabled).

4. Bump the version in `package.json` and `package-lock.json`:
   - Run:
     `npm version <X.Y.Z> --no-git-tag-version`

5. Run pre-release verification locally:
   - Run:
     `npm run typecheck` and `npm run build` (and `npm test` to confirm zero regressions).
   - Do not proceed to commit or tag if typecheck, build, or tests fail.

6. Write concise Chinese release notes into the annotated Git tag:
   - Summarize all user-facing changes since the previous `v*` tag in clear Chinese bullet points (e.g., `新增` / `优化` / `修复`).
   - Do NOT use a bare placeholder like `Release vX.Y.Z` as the tag message.
   - Example:
     ```bash
     git tag -a vX.Y.Z -m "### 更新内容
     - **新增**：...
     - **优化**：...
     - **修复**：..."
     ```
   - `.github/workflows/build-windows.yml` (`publish-release`) automatically extracts the annotated tag message and publishes it to GitHub Releases (and the Windows in-app updater dialog), appending the standard Windows installer instructions below it.

7. Commit, tag, and push to GitHub:
   - Stage all intended release changes, commit with a concise release message (for example, `chore(release): vX.Y.Z` or a summary of included features plus version bump), create the annotated tag `vX.Y.Z` with the Chinese release notes, and push `main` + tag (`git push origin main --follow-tags`).

8. Report release status concisely:
   - State the published version, commit hash, tag `vX.Y.Z`, a brief summary of the included release notes, and direct links to GitHub Actions (`https://github.com/kangjian-haha/jav-shelf/actions`) and Releases (`https://github.com/kangjian-haha/jav-shelf/releases`).
   - Confirm that GitHub Actions will build Windows NSIS (`x64`, with `latest.yml` and `.blockmap` for in-app auto-update), with no portable or macOS build.

## Gotchas

- **No portable builds**: Never re-add the `portable` target to `electron-builder.yml` or the release workflow.
- **Windows-only CI**: macOS builds are intentionally disabled in `.github/workflows/build-windows.yml` (while keeping `mac` config in `electron-builder.yml` intact for future re-enabling).
- **Windows auto-update metadata**: Always keep `release/latest.yml` and `release/*.blockmap` uploaded alongside `release/*.exe` in GitHub Releases, or `electron-updater` in-app updates will fail with 404.
- **Unsigned CI builds**: Keep `CSC_IDENTITY_AUTO_DISCOVERY: false` in GitHub Actions so unsigned Windows builds succeed without certificates.
