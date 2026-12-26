import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(readText(rel));
const pkg = readJson('package.json');

test('发布清单：公开包名、许可、DSH 兼容范围、运行入口与文件白名单齐全', () => {
  assert.equal(pkg.name, 'dsh-classroom');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.private, undefined, 'public package must not be private');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dependencies, undefined, 'runtime must stay dependency-free');
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.3');
  assert.equal(pkg.main, './index.js');
  assert.equal(pkg.exports['.'], './index.js');
  assert.equal(pkg.exports['./client'], './client.js');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.exports['./icon'], './icon.svg');
  assert.ok(existsSync(path.join(ROOT, 'LICENSE')));
  assert.match(readText('LICENSE'), /^MIT License\n/);

  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'));
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-slots'));

  for (const required of ['index.js', 'client.js', 'lib', 'web', 'docs', 'locale/*.json', 'icon.svg', 'cordis.patch.yml', 'README.md', 'README.en.md', 'LICENSE', 'CHANGELOG.md', 'PRIVACY.md', 'SECURITY.md', 'CONTRIBUTING.md', 'RELEASE.md']) {
    assert.ok(pkg.files.includes(required), `files whitelist is missing ${required}`);
  }
  for (const entry of pkg.files) {
    if (entry.includes('*')) {
      if (entry === 'locale/*.json') {
        for (const lang of ['en', 'zh']) assert.ok(existsSync(path.join(ROOT, 'locale', `${lang}.json`)));
      }
      continue;
    }
    assert.ok(existsSync(path.join(ROOT, entry)), `files whitelist points to missing ${entry}`);
  }
  // Tests and CI metadata belong on GitHub, not in the runtime npm tarball.
  for (const excluded of ['test', 'test/package.test.mjs', '.github', '.git', 'node_modules', '.dsh-classroom']) {
    assert.ok(!pkg.files.includes(excluded), `${excluded} must not be in npm files whitelist`);
  }
});

test('插件展示元数据：中英标题/说明/详情完整，详情是存在的单图文档', () => {
  const locales = {};
  for (const lang of ['en', 'zh']) {
    locales[lang] = readJson(`locale/${lang}.json`).meta;
    const meta = locales[lang];
    assert.equal(typeof meta.title, 'string');
    assert.ok(meta.title.length > 1 && meta.title.trim() === meta.title);
    assert.equal(typeof meta.description, 'string');
    assert.ok(meta.description.length > 120, 'description should explain capability, usage, data and limitations');
    assert.ok(meta.description.includes('Ctrl+Alt+B'));
    assert.ok(meta.description.includes('共学讲堂'));
    assert.ok(meta.description.includes('.dsh-classroom/studio.json'));
    assert.match(meta.description, /telemetry|遥测/);
    assert.equal(typeof meta.detail, 'string');
    assert.match(meta.detail, /^docs\/DETAIL(?:\.[a-z]+)?\.md$/);
    assert.ok(existsSync(path.join(ROOT, meta.detail)));
    const lines = readText(meta.detail).trim().split(/\r?\n/);
    assert.equal(lines.length, 1, 'DSH detail document must contain exactly one image line');
    const match = lines[0].match(/^!\[[^\]]+\]\(([^)]+)\)$/);
    assert.ok(match, 'detail document must be a single Markdown image with alt text');
    assert.ok(!/^[a-z]+:|^\//.test(match[1]), 'image must be a package-relative path');
    const asset = path.resolve(ROOT, path.dirname(meta.detail), match[1]);
    assert.ok(asset.startsWith(path.join(ROOT, 'docs') + path.sep), 'image must live beside the detail doc');
    assert.ok(existsSync(asset), `missing detail image ${asset}`);
    assert.ok(['.webp', '.png', '.jpg', '.jpeg', '.svg'].includes(path.extname(asset).toLowerCase()));
    assert.ok(statSync(asset).size > 1024 && statSync(asset).size < 5 * 1024 * 1024);
  }
  assert.equal(locales.en.title, 'Classroom');
  assert.equal(locales.zh.title, '共学讲堂');
  assert.equal(locales.en.detail, 'docs/DETAIL.md');
  assert.equal(locales.zh.detail, 'docs/DETAIL.zh.md');
  assert.ok(locales.en.description.includes('Simplified Chinese'));
  assert.ok(locales.zh.description.includes('简体中文'));

  const iconPath = pkg.exports['./icon'];
  assert.equal(iconPath, './icon.svg');
  const icon = readText('icon.svg');
  assert.match(icon, /^<svg\b[^>]*\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(icon, /viewBox="0 0 64 64"/);
  assert.ok(statSync(path.join(ROOT, 'icon.svg')).size < 256 * 1024);
});

test('发布身份一致：Host/Client 模块、路由与数据目录已去本地化，浏览器副本同步', () => {
  const host = readText('index.js');
  const client = readText('client.js');
  const patch = readText('cordis.patch.yml');
  assert.ok(host.includes(`export const name = '${pkg.name}'`));
  assert.ok(host.includes(`const VERSION = '${pkg.version}'`));
  assert.ok(host.includes("const ROUTE = '/dsh-classroom'"));
  assert.ok(host.includes("const DATA_DIR = '.dsh-classroom'"));
  assert.ok(host.includes("path.join(homedir(), '.dsh', 'classroom', 'last-workspace.txt')"));
  assert.match(patch, new RegExp(`name:\\s*${pkg.name}\\s*$`, 'm'));
  assert.ok(client.includes("id: 'dsh-classroom'"));
  assert.ok(client.includes("const STUDIO_URL = '/dsh-classroom/'"));
  assert.ok(client.includes("id: 'dsh-classroom',\n            title:"), 'guide entry id must be public');

  assert.equal(readFileSync(path.join(ROOT, 'lib/engine.js'), 'utf8'), readFileSync(path.join(ROOT, 'web/engine.js'), 'utf8'));
  assert.equal(readFileSync(path.join(ROOT, 'icon.svg'), 'utf8'), readFileSync(path.join(ROOT, 'web/icon.svg'), 'utf8'));

  for (const rel of ['index.js', 'client.js', 'cordis.patch.yml', 'lib/classroom.js', 'lib/engine.js', 'lib/studio.js', 'web/app.js', 'web/engine.js', 'web/index.html']) {
    const text = readText(rel);
    for (const stale of ['@local/', 'dsh-motor-studio', 'dc-motor-studio', 'WIT_User', 'D:\\\\', 'C:\\\\']) {
      assert.ok(!text.includes(stale), `${rel} still contains non-public identifier ${stale}`);
    }
  }
});

test('GitHub 项目文档：首页双语、许可证、隐私、发布手册、CI 与本地 Markdown 引用有效', () => {
  for (const rel of ['README.md', 'README.en.md', 'LICENSE', 'PRIVACY.md', 'SECURITY.md', 'CONTRIBUTING.md', 'RELEASE.md', 'CHANGELOG.md', 'docs/ARCHITECTURE.md', '.github/workflows/ci.yml', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml', '.gitignore', '.gitattributes', '.editorconfig']) {
    assert.ok(existsSync(path.join(ROOT, rel)), `GitHub package is missing ${rel}`);
    assert.ok(readFileSync(path.join(ROOT, rel), 'utf8').trim().length > 0, `${rel} must not be empty`);
  }
  const ci = readText('.github/workflows/ci.yml');
  assert.match(ci, /node: \[22\.x, 24\.x\]/);
  assert.match(ci, /npm test/);
  assert.match(ci, /npm pack --dry-run/);
  assert.match(ci, /permissions:\s*\n\s*contents: read/);
  assert.ok(readText('CHANGELOG.md').includes('## [0.2.0]'));
  assert.ok(readText('README.md').includes('[English](README.en.md)'));
  assert.ok(readText('README.en.md').includes('[简体中文](README.md)'));

  for (const readme of ['README.md', 'README.en.md']) {
    const text = readText(readme);
    const targets = [];
    for (const match of text.matchAll(/<img\s+[^>]*src="([^"]+)"/g)) targets.push(match[1]);
    for (const match of text.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) targets.push(match[1]);
    for (const raw of targets) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('#')) continue;
      const file = decodeURIComponent(raw.split('#')[0]);
      assert.ok(file.length > 0, `empty link in ${readme}`);
      assert.ok(existsSync(path.resolve(ROOT, file)), `${readme} links to missing ${raw}`);
    }
  }
  for (const rel of ['docs/DETAIL.md', 'docs/DETAIL.zh.md']) {
    const img = readText(rel).match(/\]\(([^)]+)\)/)[1];
    assert.ok(existsSync(path.join(ROOT, 'docs', img)), `missing localized detail image ${img}`);
  }
});
