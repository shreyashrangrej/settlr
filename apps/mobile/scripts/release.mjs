// Releases the Android app. `pnpm release:android patch|minor|major` (from
// the repo root) bumps `version` in app.json, commits it, tags the commit
// vX.Y.Z and pushes both to main. Then Expo (EAS Build, the `release` profile
// in eas.json) builds the APK and signs it with the private key it keeps, and
// the APK goes on a GitHub release listing the changes since the last one.
// `pnpm release:android build` does only that second half, for when a build
// failed after its tag was pushed. Needs Node 22.18 or later (it loads
// src/lib/version.ts directly), the GitHub CLI signed in, and Expo signed in
// (`pnpm dlx eas-cli login`, or an access token in EXPO_TOKEN).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BUMPS, nextVersion, versionCode } from '../src/lib/version.ts'

const appDir = fileURLToPath(new URL('..', import.meta.url))
const appJson = fileURLToPath(new URL('../app.json', import.meta.url))
const git = (...args) => execFileSync('git', args, { cwd: appDir, encoding: 'utf8' }).trim()
const gh = (...args) => execFileSync('gh', args, { cwd: appDir, encoding: 'utf8' }).trim()
// Progress goes to stderr, which stays on screen; the answer is on stdout.
const eas = (...args) =>
  execFileSync('pnpm', ['--silent', 'dlx', 'eas-cli@28', ...args], {
    cwd: appDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()

function fail(message) {
  console.error(message)
  process.exit(1)
}

/** Every commit since the last release that touched the app or the backend it talks to, minus the version bumps. */
function releaseNotes(tag) {
  let previous = ''
  try {
    previous = git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`)
  } catch {
    // The first release.
  }
  const range = previous ? `${previous}..${tag}` : tag
  const commits = git(
    'log', '--no-merges', '--format=- %s', '--invert-grep', '--grep=^Android app [0-9]',
    range, '--', ':/apps/mobile', ':/packages',
  )
  if (!previous) return commits
  const repo = gh('repo', 'view', '--json', 'url', '--jq', '.url')
  return `${commits}\n\n**Full changelog**: ${repo}/compare/${previous}...${tag}`
}

/** Builds the tagged commit on Expo and puts the APK on the tag's GitHub release. */
async function buildAndPublish(tag) {
  console.log(`Expo is building ${tag}. It takes a while.`)
  const [build] = JSON.parse(
    eas('build', '--platform', 'android', '--profile', 'release', '--message', tag, '--wait', '--json', '--non-interactive'),
  )
  const url = build?.artifacts?.applicationArchiveUrl
  if (build?.status !== 'FINISHED' || !url) throw new Error('The build on Expo failed.')

  const response = await fetch(url)
  if (!response.ok) throw new Error(`Downloading the APK failed (${response.status}).`)
  const apk = join(mkdtempSync(join(tmpdir(), 'settlr-')), `settlr-${tag}.apk`)
  writeFileSync(apk, Buffer.from(await response.arrayBuffer()))

  if (JSON.parse(gh('release', 'list', '--limit', '100', '--json', 'tagName')).some((r) => r.tagName === tag)) {
    gh('release', 'upload', tag, apk, '--clobber')
  } else {
    gh('release', 'create', tag, apk, '--verify-tag', '--title', `Settlr for Android ${tag}`, '--notes', releaseNotes(tag))
  }
  console.log(`Released ${gh('release', 'view', tag, '--json', 'url', '--jq', '.url')}`)
}

const bump = process.argv[2]
if (bump !== 'build' && !BUMPS.includes(bump)) fail('Usage: pnpm release:android patch|minor|major|build')

if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') fail('Release from main.')
if (git('status', '--porcelain', '--untracked-files=no')) {
  fail("Uncommitted changes wouldn't be in the release: commit or stash them first.")
}
// Before anything is tagged: both are needed once the tag is out.
try {
  gh('auth', 'status')
  eas('whoami')
} catch {
  fail('Sign in to GitHub (gh auth login) and Expo (pnpm dlx eas-cli login, or set EXPO_TOKEN) first.')
}
git('fetch', '--quiet', '--tags', 'origin', 'main')
try {
  git('merge-base', '--is-ancestor', 'origin/main', 'HEAD')
} catch {
  fail('main is behind origin/main: pull first.')
}

const config = JSON.parse(readFileSync(appJson, 'utf8'))
const version = bump === 'build' ? config.expo.version : nextVersion(config.expo.version, bump)
const tag = `v${version}`

if (bump === 'build') {
  if (!git('tag', '--points-at', 'HEAD').split('\n').includes(tag)) fail(`Check out ${tag} on main first: the build is of this commit.`)
} else {
  if (git('tag', '--list', tag)) fail(`${tag} already exists.`)
  config.expo.version = version
  writeFileSync(appJson, `${JSON.stringify(config, null, 2)}\n`)
  git('commit', '--quiet', '-m', `Android app ${version}`, '--', 'app.json')
  git('tag', '-a', tag, '-m', `Settlr for Android ${version}`)
  try {
    git('push', '--atomic', 'origin', 'main', tag)
  } catch {
    fail(`The push failed. The commit and ${tag} are made here; push them with: git push --atomic origin main ${tag}, then run pnpm release:android build`)
  }
  console.log(`Pushed ${tag} (versionCode ${versionCode(version)}).`)
}

try {
  await buildAndPublish(tag)
} catch (error) {
  fail(`${error.message}\n${tag} is tagged but not released. Try again with: pnpm release:android build`)
}
