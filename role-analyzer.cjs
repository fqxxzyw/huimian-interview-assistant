const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const dns = require('dns').promises;
const { execFile } = require('child_process');

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.bzr',
  'dist', 'build', 'out', 'target', 'bin', 'obj',
  '.next', '.nuxt', '.output', '.cache', '.parcel-cache', '.vite',
  'vendor', 'venv', '.venv', 'env', '__pycache__', '.pytest_cache', '.mypy_cache',
  '.idea', '.vscode', '.vs', 'coverage', 'release', 'releases',
  'tmp', 'temp', 'logs', '.gradle', '.mvn', 'Pods'
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg', '.tiff', '.psd',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a', '.mp4', '.mov', '.avi', '.mkv', '.webm',
  '.zip', '.tar', '.gz', '.tgz', '.rar', '.7z', '.bz2', '.xz', '.jar', '.war', '.ear',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.class', '.pyc', '.pyo', '.o', '.a',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.sqlite', '.sqlite3', '.db', '.mdb', '.ldb', '.wasm', '.node', '.asar'
]);

const SENSITIVE_NAME_PATTERNS = [
  /^\.env(\..+)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore|crt|cer|der|ppk|kdbx)$/i,
  /^(id_rsa|id_dsa|id_ecdsa|id_ed25519)(\..+)?$/i,
  /^\.(npmrc|pypirc|netrc|dockercfg|git-credentials|htpasswd)$/i,
  /^settings\.encrypted$/i,
  /(^|[._-])(secret|secrets|credential|credentials|private[_-]?key|keystore|passwd|password)([._-]|$)/i,
  /^application-(prod|production|secret|local)\.(ya?ml|properties)$/i
];

const PRIORITY_NAMES = new Set([
  'readme.md', 'readme.txt', 'readme',
  'package.json', 'pom.xml', 'build.gradle', 'build.gradle.kts',
  'pyproject.toml', 'requirements.txt', 'go.mod', 'cargo.toml',
  'composer.json', 'dockerfile', 'docker-compose.yml', 'docker-compose.yaml',
  'main.py', 'app.py', 'main.go', 'main.ts', 'main.js', 'index.ts', 'index.js',
  'server.ts', 'server.js', 'application.java', 'main.cjs'
]);

const REDACT_PATTERNS = [
  { re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, rep: '[REDACTED_PRIVATE_KEY]' },
  { re: /\bsk-[A-Za-z0-9_-]{20,}\b/g, rep: '[REDACTED_API_KEY]' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, rep: '[REDACTED_GITHUB_TOKEN]' },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, rep: '[REDACTED_AWS_KEY]' },
  { re: /((?:api[_-]?key|secret|token|password|passwd|access[_-]?key)\s*[:=]\s*['"])([^'"\r\n]{8,})(['"])/gi, rep: '$1[REDACTED]$3' }
];

const LIMITS = {
  maxWalkEntries: 2500,
  maxFiles: 70,
  maxFileBytes: 24 * 1024,
  maxGitBlobReadBytes: 512 * 1024,
  maxTotalChars: 110000,
  chunkChars: 14000,
  maxTreeLines: 140,
  gitTimeoutMs: 45000,
  gitMaxBuffer: 8 * 1024 * 1024
};

function isSensitiveFile(relPath) {
  const base = path.basename(relPath);
  for (const re of SENSITIVE_NAME_PATTERNS) {
    if (re.test(base)) return true;
  }
  const parts = relPath.split(/[\\/]/);
  for (const part of parts) {
    if (/^\.aws$|^\.ssh$|^\.gnupg$/i.test(part)) return true;
  }
  return false;
}

function isBinaryExt(filePath) {
  return BINARY_EXTS.has(path.extname(filePath).toLowerCase());
}

function redactSecrets(text) {
  let out = String(text || '');
  for (const { re, rep } of REDACT_PATTERNS) {
    out = out.replace(re, rep);
  }
  return out;
}

function filePriority(relPath) {
  const lower = relPath.replace(/\\/g, '/').toLowerCase();
  const base = path.basename(lower);
  if (PRIORITY_NAMES.has(base)) return 0;
  if (/^(src|app|server|api|backend|frontend|cmd|internal|pkg|lib|core)\//.test(lower)) return 1;
  if (lower.split('/').length <= 2) return 2;
  if (/(test|spec|mock|fixture|example|demo|docs?)\//i.test(lower)) return 4;
  return 3;
}

function hasIgnoredDirSegment(relPath) {
  const parts = relPath.replace(/\\/g, '/').split('/');
  for (let i = 0; i < parts.length - 1; i++) {
    if (IGNORED_DIRS.has(parts[i])) return true;
  }
  return false;
}

function hasBinaryNullByte(buf) {
  const probeLen = Math.min(buf.length, 4096);
  for (let i = 0; i < probeLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function safeReadTextFile(absPath, maxBytes) {
  const lstat = fs.lstatSync(absPath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    return { binary: true };
  }
  const fd = fs.openSync(absPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const toRead = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(toRead);
    const bytesRead = toRead > 0 ? fs.readSync(fd, buf, 0, toRead, 0) : 0;
    const slice = buf.subarray(0, bytesRead);
    if (hasBinaryNullByte(slice)) return { binary: true };
    const text = redactSecrets(slice.toString('utf8'));
    return {
      binary: false,
      text,
      truncated: stat.size > maxBytes,
      size: stat.size
    };
  } finally {
    fs.closeSync(fd);
  }
}

function buildChunks(selectedFiles) {
  const chunks = [];
  let currentChunk = '';
  let currentFiles = [];
  for (const file of selectedFiles) {
    const block = `### FILE: ${file.path}${file.truncated ? ' (已截断)' : ''}\n${file.content}\n\n`;
    if (currentChunk && currentChunk.length + block.length > LIMITS.chunkChars) {
      chunks.push({ index: chunks.length + 1, files: currentFiles, text: currentChunk });
      currentChunk = '';
      currentFiles = [];
    }
    currentChunk += block;
    currentFiles.push(file.path);
  }
  if (currentChunk) {
    chunks.push({ index: chunks.length + 1, files: currentFiles, text: currentChunk });
  }
  return chunks;
}

function collectFilesFromPaths(inputPaths) {
  const candidates = [];
  const treeLines = [];
  let walked = 0;
  let skippedSensitive = 0;
  let skippedBinary = 0;
  let skippedIgnored = 0;
  let walkTruncated = false;

  const normalizedInputs = inputPaths.filter(p => typeof p === 'string' && path.isAbsolute(p));
  if (!normalizedInputs.length) throw new Error('未选择有效的本地文件或目录');

  const firstStat = fs.lstatSync(normalizedInputs[0]);
  if (firstStat.isSymbolicLink()) {
    throw new Error('出于安全限制，不支持直接分析符号链接目标');
  }
  const rootDir = normalizedInputs.length === 1 && firstStat.isDirectory()
    ? normalizedInputs[0]
    : path.dirname(normalizedInputs[0]);

  function walk(currentPath) {
    if (walked >= LIMITS.maxWalkEntries) {
      walkTruncated = true;
      return;
    }
    let stat;
    try {
      stat = fs.lstatSync(currentPath);
    } catch {
      return;
    }
    if (stat.isSymbolicLink()) {
      skippedIgnored++;
      return;
    }
    const rel = path.relative(rootDir, currentPath).replace(/\\/g, '/') || path.basename(currentPath);
    if (stat.isDirectory()) {
      const base = path.basename(currentPath);
      if (currentPath !== rootDir && IGNORED_DIRS.has(base)) {
        skippedIgnored++;
        return;
      }
      walked++;
      if (currentPath !== rootDir && treeLines.length < LIMITS.maxTreeLines) {
        treeLines.push(rel + '/');
      }
      let entries;
      try {
        entries = fs.readdirSync(currentPath).sort();
      } catch {
        return;
      }
      for (const entry of entries) {
        if (walked >= LIMITS.maxWalkEntries) {
          walkTruncated = true;
          break;
        }
        walk(path.join(currentPath, entry));
      }
      return;
    }
    if (!stat.isFile()) return;
    walked++;
    if (isSensitiveFile(rel)) {
      skippedSensitive++;
      return;
    }
    if (isBinaryExt(currentPath)) {
      skippedBinary++;
      return;
    }
    if (treeLines.length < LIMITS.maxTreeLines) {
      treeLines.push(rel);
    }
    candidates.push({
      absPath: currentPath,
      relPath: rel,
      priority: filePriority(rel),
      size: stat.size
    });
  }

  for (const target of normalizedInputs) {
    walk(target);
  }

  candidates.sort((a, b) => a.priority - b.priority || a.relPath.localeCompare(b.relPath));

  const selectedFiles = [];
  let totalChars = 0;
  let contentTruncated = walkTruncated;

  for (const item of candidates) {
    if (selectedFiles.length >= LIMITS.maxFiles || totalChars >= LIMITS.maxTotalChars) {
      contentTruncated = true;
      break;
    }
    let read;
    try {
      read = safeReadTextFile(item.absPath, LIMITS.maxFileBytes);
    } catch {
      continue;
    }
    if (read.binary) {
      skippedBinary++;
      continue;
    }
    if (!read.text.trim()) continue;
    const remaining = LIMITS.maxTotalChars - totalChars;
    let content = read.text;
    let fileTrunc = read.truncated;
    if (content.length > remaining) {
      content = content.slice(0, remaining);
      fileTrunc = true;
      contentTruncated = true;
    }
    totalChars += content.length;
    selectedFiles.push({
      path: item.relPath,
      content,
      truncated: fileTrunc
    });
  }

  const chunks = buildChunks(selectedFiles);

  return {
    rootLabel: path.basename(rootDir),
    treeSummary: treeLines.join('\n'),
    chunks,
    stats: {
      filesScanned: candidates.length + skippedSensitive + skippedBinary,
      filesUsed: selectedFiles.length,
      filesSkipped: (candidates.length - selectedFiles.length) + skippedSensitive + skippedBinary + skippedIgnored,
      skippedSensitive,
      skippedBinary,
      chunks: chunks.length,
      totalChars,
      truncated: contentTruncated
    }
  };
}

function isPrivateOrLocalIp(ip) {
  const clean = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrLocalIp(clean.slice(7));
  }
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // Link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // Private
    if (a === 192 && b === 168) return true; // Private
    if (a === 192 && b === 0 && parts[2] === 0) return true;
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (/^f[cd][0-9a-f]{2}:/i.test(clean)) return true; // ULA fc00::/7
    if (/^fe[89ab][0-9a-f]:/i.test(clean)) return true; // Link-local fe80::/10
    if (/^ff[0-9a-f]{2}:/i.test(clean)) return true; // Multicast
    return false;
  }
  return true;
}

function validateGitUrl(rawUrl) {
  if (typeof rawUrl !== 'string') throw new Error('请输入有效的 Git 仓库链接');
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) throw new Error('Git 仓库链接长度无效');
  if (trimmed.startsWith('-') || /[\x00-\x1f\s]/.test(trimmed)) {
    throw new Error('Git 仓库链接包含非法字符');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('仅支持标准的 https:// Git 仓库链接');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('出于安全限制，仅支持 https:// 协议的 Git 仓库链接');
  }
  if (parsed.username || parsed.password) {
    throw new Error('请勿在 Git 链接中包含账号或密钥');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !parsed.pathname || parsed.pathname === '/') {
    throw new Error('Git 仓库链接格式不完整');
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('出于安全限制，禁止访问本机或内网域名');
  }
  if (net.isIP(host) && isPrivateOrLocalIp(host)) {
    throw new Error('出于安全限制，禁止访问本机或私网 IP 地址');
  }
  return parsed.href;
}

async function assertPublicHost(urlStr) {
  const parsed = new URL(urlStr);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateOrLocalIp(host)) throw new Error('出于安全限制，禁止访问本机或私网 IP 地址');
    return;
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('无法解析 Git 仓库域名，请检查网络或仓库地址');
  }
  if (!records || !records.length) {
    throw new Error('无法解析 Git 仓库域名');
  }
  for (const rec of records) {
    if (isPrivateOrLocalIp(rec.address)) {
      throw new Error('出于安全限制，该域名解析到本机或私网地址，已拒绝访问');
    }
  }
}

function execGit(args, options = {}) {
  const nullDev = process.platform === 'win32' ? 'NUL' : '/dev/null';
  return new Promise((resolve, reject) => {
    execFile('git', args, {
      cwd: options.cwd,
      timeout: options.timeout || LIMITS.gitTimeoutMs,
      maxBuffer: options.maxBuffer || LIMITS.gitMaxBuffer,
      encoding: options.encoding || 'utf8',
      windowsHide: true,
      env: {
        PATH: process.env.PATH || '',
        SystemRoot: process.env.SystemRoot || '',
        TEMP: process.env.TEMP || os.tmpdir(),
        TMP: process.env.TMP || os.tmpdir(),
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: '',
        SSH_ASKPASS: '',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: nullDev
      }
    }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') {
          reject(new Error('本机未检测到 git 命令，请先安装 Git 或改用本地目录分析'));
          return;
        }
        if (err.killed) {
          reject(new Error('Git 操作超时或超出资源限制，请改用本地目录分析'));
          return;
        }
        const detail = String(stderr || err.message || '').trim().slice(0, 260);
        reject(new Error('Git 仓库拉取失败：' + (detail || '请检查仓库地址是否为公开 HTTPS 仓库')));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function collectFromGitUrl(rawUrl) {
  const safeUrl = validateGitUrl(rawUrl);
  await assertPublicHost(safeUrl);

  const nullDev = process.platform === 'win32' ? 'NUL' : '/dev/null';
  const tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'huimian-git-'));
  const repoDir = path.join(tempRoot, 'repo');
  try {
    // 安全克隆：隔离全局/系统配置与凭据、禁止重定向、禁用 hooks/fsmonitor/symlinks/子模块、不执行 checkout（避免 smudge/clean/LFS filter）
    await execGit([
      '-c', 'credential.helper=',
      '-c', 'http.followRedirects=false',
      '-c', 'http.lowSpeedLimit=1024',
      '-c', 'http.lowSpeedTime=15',
      '-c', 'core.hooksPath=' + nullDev,
      '-c', 'core.fsmonitor=false',
      '-c', 'core.symlinks=false',
      '-c', 'protocol.file.allow=never',
      '-c', 'submodule.recurse=false',
      'clone',
      '--no-checkout',
      '--depth=1',
      '--single-branch',
      '--no-tags',
      '--',
      safeUrl,
      repoDir
    ]);

    // 直接从 Git 对象库读取文件列表，绝不 checkout 到工作区，也不跟随符号链接（mode 120000）
    const { stdout: treeRaw } = await execGit(['ls-tree', '-r', '-z', '-l', 'HEAD'], { cwd: repoDir });
    const entries = String(treeRaw || '').split('\0').filter(Boolean);

    const candidates = [];
    const treeLines = [];
    let skippedSensitive = 0;
    let skippedBinary = 0;
    let skippedIgnored = 0;
    let walkTruncated = false;

    for (const entry of entries) {
      if (candidates.length + skippedSensitive + skippedBinary + skippedIgnored >= LIMITS.maxWalkEntries) {
        walkTruncated = true;
        break;
      }
      const tabIdx = entry.indexOf('\t');
      if (tabIdx < 0) continue;
      const meta = entry.slice(0, tabIdx).trim().split(/\s+/);
      const relPath = entry.slice(tabIdx + 1).replace(/\\/g, '/');
      const mode = meta[0];
      const type = meta[1];
      const oid = meta[2];
      const size = Number(meta[3]);

      // 仅读取普通文件 blob（跳过 120000 符号链接、160000 submodule 等）
      if (type !== 'blob' || mode === '120000' || mode === '160000') {
        skippedIgnored++;
        continue;
      }
      if (hasIgnoredDirSegment(relPath)) {
        skippedIgnored++;
        continue;
      }
      if (isSensitiveFile(relPath)) {
        skippedSensitive++;
        continue;
      }
      if (isBinaryExt(relPath)) {
        skippedBinary++;
        continue;
      }
      if (treeLines.length < LIMITS.maxTreeLines) {
        treeLines.push(relPath);
      }
      if (Number.isFinite(size) && size > LIMITS.maxGitBlobReadBytes) {
        skippedIgnored++;
        continue;
      }
      candidates.push({
        oid,
        relPath,
        priority: filePriority(relPath),
        size: Number.isFinite(size) ? size : 0
      });
    }

    candidates.sort((a, b) => a.priority - b.priority || a.relPath.localeCompare(b.relPath));

    const selectedFiles = [];
    let totalChars = 0;
    let contentTruncated = walkTruncated;

    for (const item of candidates) {
      if (selectedFiles.length >= LIMITS.maxFiles || totalChars >= LIMITS.maxTotalChars) {
        contentTruncated = true;
        break;
      }
      let buf;
      try {
        const res = await execGit(['cat-file', 'blob', item.oid], {
          cwd: repoDir,
          encoding: 'buffer',
          maxBuffer: LIMITS.maxGitBlobReadBytes + 64 * 1024
        });
        buf = Buffer.isBuffer(res.stdout) ? res.stdout : Buffer.from(res.stdout || '');
      } catch {
        continue;
      }
      if (hasBinaryNullByte(buf)) {
        skippedBinary++;
        continue;
      }
      const truncatedByBytes = buf.length > LIMITS.maxFileBytes;
      const slice = truncatedByBytes ? buf.subarray(0, LIMITS.maxFileBytes) : buf;
      let content = redactSecrets(slice.toString('utf8'));
      if (!content.trim()) continue;
      const remaining = LIMITS.maxTotalChars - totalChars;
      let fileTrunc = truncatedByBytes;
      if (content.length > remaining) {
        content = content.slice(0, remaining);
        fileTrunc = true;
        contentTruncated = true;
      }
      totalChars += content.length;
      selectedFiles.push({
        path: item.relPath,
        content,
        truncated: fileTrunc
      });
    }

    const chunks = buildChunks(selectedFiles);

    return {
      rootLabel: safeUrl,
      treeSummary: treeLines.join('\n'),
      chunks,
      stats: {
        filesScanned: candidates.length + skippedSensitive + skippedBinary,
        filesUsed: selectedFiles.length,
        filesSkipped: (candidates.length - selectedFiles.length) + skippedSensitive + skippedBinary + skippedIgnored,
        skippedSensitive,
        skippedBinary,
        chunks: chunks.length,
        totalChars,
        truncated: contentTruncated
      }
    };
  } finally {
    await fs.promises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  collectFilesFromPaths,
  collectFromGitUrl,
  validateGitUrl,
  isPrivateOrLocalIp,
  isSensitiveFile,
  redactSecrets,
  LIMITS
};
