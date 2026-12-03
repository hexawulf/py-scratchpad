// Author:      0xWulf <dev@0xwulf.dev>
// Description: Contract test for .github/workflows/release.yml (and ci.yml):
//              the release workflow must stay tag-gated, least-privilege,
//              SHA-pinned and credential-clean; every image build must refresh
//              the apk upgrade layer (APK_REFRESH); the Trivy gate must scan
//              both architectures and fail on fixable CRITICAL; the pushed
//              image must be attested (GitHub artifact attestation); and the
//              GitHub release must be created from the CHANGELOG with the SBOM
//              and SHA256SUMS as assets. Run by CI:
//              node scripts/release-workflow.test.mjs
// Modified:    2026-12-03

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
const wf = readFileSync(`${ROOT}/.github/workflows/release.yml`, 'utf8')
const ci = readFileSync(`${ROOT}/.github/workflows/ci.yml`, 'utf8')
const dockerfile = readFileSync(`${ROOT}/Dockerfile`, 'utf8')

let pass = 0
let fail = 0
function check(name, ok, detail = '') {
  if (ok) {
    pass++
    console.log(`PASS  ${name}`)
  } else {
    fail++
    console.log(`FAIL  ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`)
  }
}

const publishBlock = wf.slice(wf.indexOf('  publish:'), wf.indexOf('  release:'))
const releaseBlock = wf.slice(wf.indexOf('  release:'))

// 1. only release tags (and manual dispatch) trigger the release
check('triggered by tags v*.*.*', /tags:\s*\['v\*\.\*\.\*'\]/.test(wf))
check('no pull_request trigger in release.yml', !/\n\s*pull_request:/.test(wf))

// 2. least privilege: top level contents: read only
check('top-level permissions are contents: read', /^permissions:\s*\n\s*contents: read\s*$/m.test(wf))
check('publish job declares environment: release', /environment: release/.test(publishBlock))
check('publish job has no contents: write', !/contents:\s*write/.test(publishBlock))
check(
  'publish job can attest (id-token + attestations write)',
  /id-token:\s*write/.test(publishBlock) && /attestations:\s*write/.test(publishBlock),
)
check(
  'release job only writes contents',
  /contents:\s*write/.test(releaseBlock) &&
    !/(pull-requests|issues|id-token|attestations|security-events):\s*write/.test(releaseBlock),
)
check('release job needs tag and publish', /needs:\s*\[tag, publish\]/.test(releaseBlock))

// 3. every uses: is pinned to a full SHA (local workflow refs like ./.github/workflows/ci.yml are fine)
for (const [label, text] of [['release.yml', wf], ['ci.yml', ci]]) {
  const uses = [...text.matchAll(/uses:\s*([^\s]+)\s*(?:#\s*(.+))?$/gm)]
    .map((m) => ({ ref: m[1], comment: m[2] || '' }))
    .filter((u) => !u.ref.startsWith('./'))
  check(`${label}: all actions pinned to full SHAs`, uses.every((u) => /@[0-9a-f]{40}$/.test(u.ref)), uses)
  check(`${label}: every SHA pin carries a version comment`, uses.every((u) => /^v?\d/.test(u.comment)), uses)
}

// 4. no persisted credentials anywhere, in either workflow
for (const [label, text] of [['release.yml', wf], ['ci.yml', ci]]) {
  check(
    `${label}: all checkouts set persist-credentials: false`,
    (text.match(/persist-credentials:\s*false/g) || []).length ===
      (text.match(/uses: actions\/checkout/g) || []).length,
  )
}

// 4b. every image build refreshes the apk upgrade layer (no stale cached packages)
const both = `${wf}\n${ci}`
check(
  'every docker/build-push-action step passes APK_REFRESH=${{ github.run_id }}',
  (both.match(/^\s*APK_REFRESH=\$\{\{ github\.run_id \}\}$/gm) || []).length ===
    (both.match(/uses: docker\/build-push-action/g) || []).length,
)
check(
  'Dockerfile consumes APK_REFRESH in the apk upgrade RUN',
  /ARG APK_REFRESH=/.test(dockerfile) &&
    /apk upgrade --no-cache --ignore nginx/.test(dockerfile) &&
    /\$\{APK_REFRESH\}/.test(dockerfile),
)

// 5. tag == package.json version
check('tag matches package.json version', /v\$pkg" != "\$TAG"/.test(wf))

// 6. Trivy gate: both architectures scanned via exported archives, CRITICAL and
//    HIGH counted, fixable CRITICAL fails the release before Docker Hub
check('Trivy gate (fixable CRITICAL) present', /Trivy gate \(fixable CRITICAL\)/.test(wf))
check('amd64 and arm64 archives both scanned', /amd64\.tar/.test(wf) && /arm64\.tar/.test(wf) && /--input/.test(wf))
check('CRITICAL and HIGH both counted', /CRITICAL/.test(wf) && /HIGH/.test(wf))
check('gate fails on fixable CRITICAL', /\$CRIT" -eq 0/.test(wf))
check('trivy image itself pinned by digest', /aquasec\/trivy:[0-9.]+@sha256:[0-9a-f]{64}/.test(wf))
check('scan job has no Docker Hub secrets and no docker socket mount', !/secrets\.DOCKERHUB/.test(wf.slice(wf.indexOf('  scan:'), wf.indexOf('  publish:'))) && !/-v [^\n]*docker\.sock/.test(wf))

// 7. artifact attestation of the pushed multi-arch index
check('attest-build-provenance step present and SHA-pinned', /actions\/attest-build-provenance@[0-9a-f]{40}/.test(wf))
check(
  'attestation subject is the Docker Hub image index',
  /subject-name:\s*index\.docker\.io\/0xwulf\/py-scratchpad/.test(wf) &&
    /subject-digest:\s*"\$\{\{ steps\.push\.outputs\.digest \}\}"/.test(wf),
)
check('attestation pushed to the registry', /push-to-registry:\s*true/.test(wf))
check('publish step has id: push and the job exports its digest', /id: push/.test(publishBlock) && /digest: \$\{\{ steps\.push\.outputs\.digest \}\}/.test(wf))

// 8. sbom + provenance stay on the build
check('build pushes sbom: true', /sbom:\s*true/.test(wf))
check('build pushes provenance: mode=max', /provenance:\s*mode=max/.test(wf))

// 9. GitHub release job: notes from CHANGELOG, SBOM + SHA256SUMS assets
check('gh release create with --verify-tag', /gh release create "\$TAG" --verify-tag/.test(releaseBlock))
check('release title keeps the py-scratchpad <tag> style', /--title "py-scratchpad \$TAG"/.test(releaseBlock))
check('notes come from the CHANGELOG', /CHANGELOG\.md/.test(releaseBlock) && /awk/.test(releaseBlock))
check('notes must be non-empty', /no non-empty section for/.test(releaseBlock))
check('SBOM asset extracted with imagetools', /imagetools inspect .*--format '\{\{json \.SBOM\}\}'/.test(releaseBlock))
check('SHA256SUMS asset created and attached', /sha256sum .* > SHA256SUMS/.test(releaseBlock) && /SHA256SUMS/.test(releaseBlock))

// 10. CI runs this contract test
check('CI runs the contract test', /node scripts\/release-workflow\.test\.mjs/.test(ci))

// 11. release.yml calls ci.yml as a reusable workflow (job `test`). GitHub
// refuses the whole run at startup ("startup_failure", no job runs) when any
// job in the called workflow requests a permission the caller job does not
// grant, even a job whose `if:` would skip it. That broke the v0.4.0 tag.
// So every `<scope>: write` in ci.yml must also be granted by release.yml's
// `test` job.
const testBlock = wf.slice(wf.indexOf('\n  test:'), wf.indexOf('\n  scan:'))
const ciWrites = [...new Set([...ci.matchAll(/^\s+([a-z-]+): write\b/gm)].map((m) => m[1]))]
const missing = ciWrites.filter((scope) => !new RegExp(`^\\s+${scope}: write\\b`, 'm').test(testBlock))
check(
  'release.yml test job grants every write permission ci.yml jobs request',
  missing.length === 0,
  missing.length ? `missing in release.yml test job: ${missing.join(', ')}` : '',
)

console.log(`release-workflow contract: passed: ${pass}  failed: ${fail}`)
process.exit(fail ? 1 : 0)
