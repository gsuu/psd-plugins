// 플러그인 번들 → dist/ → release/css-note/css-note.ccx
// 개발용 자체 검사 빌드: node css-note/build.mjs --selftest
//   → dist-selftest/ → release/dev/css-note-selftest.ccx (다른 id라 정식판과 따로 설치됨)
// 이름 변경 (F50, 2026-12-08): PSD Diff 플러그인 → css-note. PSD 안 그룹 이름 '# 폰트 정보'·XMP 키·shared/ 약속은 그대로
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const selftest = process.argv.includes('--selftest');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = resolve(here, selftest ? 'dist-selftest' : 'dist');
const ccx = resolve(root, selftest ? 'release/dev/css-note-selftest.ccx' : 'release/css-note/css-note.ccx');
const manifest = JSON.parse(readFileSync(resolve(here, 'manifest.json'), 'utf-8'));

rmSync(dist, { recursive: true, force: true });
mkdirSync(resolve(dist, 'icons'), { recursive: true });
mkdirSync(dirname(ccx), { recursive: true });

const common = { outfile: resolve(dist, 'main.js'), bundle: true, format: 'iife', platform: 'neutral', external: ['fs', 'os', 'photoshop', 'uxp'] };
if (selftest) {
  // 정식 main.js + 자체 검사(버튼을 패널에 붙임). 정식 빌드에는 selftest.js가 들어가지 않음
  await build({ ...common, stdin: { contents: "import './main.js';\nimport './selftest.js';\n", resolveDir: here, sourcefile: 'selftest-entry.js' },
    define: { PSDDIFF_VERSION: JSON.stringify(`${manifest.version}-selftest`), SELFTEST_REPORT_DIR: JSON.stringify(process.env.SELFTEST_REPORT_DIR || '') } });
  manifest.id = 'com.cttd.cssnote.selftest';
  manifest.name = 'css-note 자체 검사';
  manifest.entrypoints = manifest.entrypoints.map(e => ({ ...e, label: { default: 'css-note 자체 검사' } }));
  // 보고서 파일(~/Downloads/PSD Diff)을 쓰려면 필요. 정식판에는 없음
  manifest.requiredPermissions = { ...(manifest.requiredPermissions || {}), localFileSystem: 'fullAccess' };
} else {
  await build({ ...common, entryPoints: [resolve(here, 'main.js')] });
}
// 정식판 매니페스트는 그대로 복사, 자체 검사판만 바꾼 내용으로
if (selftest) writeFileSync(resolve(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
else cpSync(resolve(here, 'manifest.json'), resolve(dist, 'manifest.json'));
cpSync(resolve(here, 'index.html'), resolve(dist, 'index.html'));
// 매니페스트 크기(23px, 2배 46px)에 딱 맞춘 아이콘
for (const f of ['icon.png', 'icon@2x.png']) cpSync(resolve(here, 'icons', f), resolve(dist, 'icons', f));

// .ccx = manifest.json이 맨 위에 있는 zip
rmSync(ccx, { force: true });
execFileSync('zip', ['-r', '-q', ccx, '.'], { cwd: dist });
console.log('→', ccx);
