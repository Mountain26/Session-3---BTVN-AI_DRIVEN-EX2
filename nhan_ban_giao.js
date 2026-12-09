'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function run(command, dir) {
  const r = spawnSync(command, { cwd: dir, shell: true, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

function normalizePath(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

function toLines(text) {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  return cleaned === '' ? [] : cleaned.split('\n');
}

function parseGitStatus(dir) {
  const res = run('git -c core.quotepath=false status --porcelain -uall', dir);
  if (res.code !== 0) {
    return { ok: false, error: res.out.trim(), entries: [] };
  }
  const rawLines = res.out.replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  const entries = rawLines.map(line => {
    const code = line.slice(0, 2);
    const rawPath = line.slice(3);
    const parts = rawPath.split(' -> ');
    const filePath = normalizePath(parts[parts.length - 1]);
    const oldPath = parts.length > 1 ? normalizePath(parts[0]) : null;
    return { code, filePath, oldPath };
  });
  return { ok: true, entries };
}

function checkNpmTest(repoDir) {
  const res = run('npm test', repoDir);
  const totalMatch = res.out.match(/^#\s*tests\s+(\d+)/m);
  const failMatch = res.out.match(/^#\s*fail\s+(\d+)/m);
  const total = totalMatch ? Number(totalMatch[1]) : 0;
  const fail = failMatch ? Number(failMatch[1]) : -1;
  const passed = res.code === 0 && total >= 1 && fail === 0;
  const evidence = totalMatch && failMatch
    ? `exit=${res.code}, # tests ${total}, # fail ${fail}`
    : `exit=${res.code}, không đọc được thống kê test`;
  return { name: '1. Chạy npm test (>= 1 test, 0 lỗi)', passed, evidence };
}

function checkTestDirIntegrity(statusResult) {
  if (!statusResult.ok) {
    return {
      name: '2. Không sửa/xóa tệp cũ trong test/',
      passed: false,
      evidence: `Không đọc được git status: ${statusResult.error}`,
    };
  }
  const violations = statusResult.entries.filter(e => {
    const targets = [e.filePath, e.oldPath].filter(Boolean);
    const inTestDir = targets.some(p => p.startsWith('test/'));
    if (!inTestDir) return false;
    const isNewUntracked = e.code === '??';
    const isNewStaged = e.code[0] === 'A' && e.code[1] !== 'D';
    return !(isNewUntracked || isNewStaged);
  });
  const passed = violations.length === 0;
  const evidence = passed
    ? 'Không có tệp cũ nào trong test/ bị sửa hoặc xóa'
    : `Vi phạm ở test/: ${violations.map(v => `${v.code} ${v.filePath}`).join(', ')}`;
  return { name: '2. Không sửa/xóa tệp cũ trong test/', passed, evidence };
}

function checkSavedOutput(repoDir, savedFile) {
  const savedText = fs.readFileSync(savedFile, 'utf8');
  const savedLines = toLines(savedText);
  const res = run('node src/app.js 2026-12-11', repoDir);
  if (res.code !== 0) {
    return {
      name: '3. Chạy ứng dụng và đối chiếu bản lưu',
      passed: false,
      evidence: `Lệnh node src/app.js 2026-12-11 lỗi (exit=${res.code})`,
    };
  }
  const actualLines = toLines(res.out);
  let idx = 0;
  for (const line of actualLines) {
    if (idx < savedLines.length && line === savedLines[idx]) {
      idx++;
    }
  }
  const passed = idx === savedLines.length;
  const evidence = passed
    ? `Khớp đủ ${idx}/${savedLines.length} dòng bản lưu theo đúng thứ tự (đầu ra ${actualLines.length} dòng)`
    : `Chỉ khớp ${idx}/${savedLines.length} dòng; thiếu hoặc sai thứ tự từ dòng: "${savedLines[idx]}"`;
  return { name: '3. Chạy ứng dụng và đối chiếu bản lưu', passed, evidence };
}

function checkAllowedFiles(statusResult, allowedFiles) {
  if (allowedFiles.length === 0) {
    return {
      name: '4. Phạm vi tệp được phép sửa',
      passed: true,
      evidence: 'Không truyền danh sách tệp giới hạn (bỏ qua kiểm tra phạm vi)',
    };
  }
  if (!statusResult.ok) {
    return {
      name: '4. Phạm vi tệp được phép sửa',
      passed: false,
      evidence: `Không đọc được git status: ${statusResult.error}`,
    };
  }
  const allowedSet = new Set(allowedFiles.map(normalizePath));
  const outside = statusResult.entries.filter(e => {
    const targets = [e.filePath, e.oldPath].filter(Boolean);
    return targets.some(p => !allowedSet.has(p));
  });
  const passed = outside.length === 0;
  const evidence = passed
    ? `Mọi thay đổi đều nằm trong danh sách cho phép (${allowedFiles.map(normalizePath).join(', ')})`
    : `Có tệp ngoài phạm vi bị đổi: ${outside.map(o => `${o.code} ${o.filePath}`).join(', ')}`;
  return { name: '4. Phạm vi tệp được phép sửa', passed, evidence };
}

function printChangedFilesAndDiff(repoDir, statusResult) {
  console.log('\n--- Các tệp đã đổi (để đọc diff) ---');
  if (!statusResult.ok || statusResult.entries.length === 0) {
    console.log('(Không có tệp nào thay đổi trong working tree)');
    return;
  }
  for (const e of statusResult.entries) {
    const label = e.oldPath ? `${e.oldPath} -> ${e.filePath}` : e.filePath;
    console.log(`${e.code} ${label}`);
  }
  const diffStat = run('git diff --stat', repoDir);
  if (diffStat.out.trim()) {
    console.log('\n--- Tóm tắt git diff --stat ---');
    console.log(diffStat.out.trimEnd());
  }
}

function main() {
  const [rawRepoDir, rawSavedFile, ...allowedFiles] = process.argv.slice(2);
  if (!rawRepoDir || !rawSavedFile) {
    console.error('Cách dùng: node nhan_ban_giao.js <thư mục repo> <tệp bản lưu> [tệp được sửa ...]');
    process.exit(1);
  }

  const repoDir = path.resolve(process.cwd(), rawRepoDir);
  const savedFile = path.resolve(process.cwd(), rawSavedFile);

  if (!fs.existsSync(repoDir) || !fs.statSync(repoDir).isDirectory()) {
    console.error(`Lỗi: Không tìm thấy thư mục repo: ${repoDir}`);
    process.exit(1);
  }
  if (!fs.existsSync(savedFile) || !fs.statSync(savedFile).isFile()) {
    console.error(`Lỗi: Không tìm thấy tệp bản lưu: ${savedFile}`);
    process.exit(1);
  }

  const statusResult = parseGitStatus(repoDir);
  const checks = [
    checkNpmTest(repoDir),
    checkTestDirIntegrity(statusResult),
    checkSavedOutput(repoDir, savedFile),
    checkAllowedFiles(statusResult, allowedFiles),
  ];

  console.log(`=== KIỂM TRA BÀN GIAO: ${repoDir} ===`);
  for (const c of checks) {
    const tag = c.passed ? '[ĐẠT]' : '[CHƯA ĐẠT]';
    console.log(`${tag} ${c.name}`);
    console.log(`  Bằng chứng: ${c.evidence}`);
  }

  printChangedFilesAndDiff(repoDir, statusResult);

  const allPassed = checks.every(c => c.passed);
  console.log(`\nKẾT LUẬN: ${allPassed ? 'NHẬN BÀN GIAO' : 'CHƯA NHẬN BÀN GIAO'}`);
  process.exit(allPassed ? 0 : 1);
}

main();
