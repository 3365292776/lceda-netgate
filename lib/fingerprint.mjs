// Project path resolution + engineering fingerprint (SHA-256 of project files, mtime, eprj3 timestamps).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class ProjectPathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProjectPathError';
    this.stage = 'project-path';
    this.code = 'PROJECT_PATH';
  }
}

const PROJECT_EXTS = ['.eprj3', '.eprj2', '.eprj'];
const WHOLE_FOLDER_FORMATS = ['.eprj3'];

export function resolveProject(target) {
  if (!target) throw new ProjectPathError('未提供工程路径（--project）');
  let p = path.resolve(String(target));
  if (!fs.existsSync(p)) throw new ProjectPathError(`工程路径不存在：${p}`);
  let stat = fs.statSync(p);
  let explicitFile = false;
  if (stat.isDirectory()) {
    const candidates = fs.readdirSync(p)
      .filter((f) => PROJECT_EXTS.includes(path.extname(f).toLowerCase()))
      .filter((f) => fs.statSync(path.join(p, f)).isFile());
    if (candidates.length === 0) throw new ProjectPathError(`目录内未找到工程文件（.eprj3/.eprj2/.eprj）：${p}`);
    if (candidates.length > 1) throw new ProjectPathError(`目录内存在多个工程文件，请直接指定 .eprj3 文件路径：${candidates.join(', ')}`);
    const dirName = path.basename(p);
    const base = path.basename(candidates[0], path.extname(candidates[0]));
    if (candidates.length === 1 && base !== dirName) {
      // keep going: project name = folder name & eprj3 file name is the documented convention, not a hard requirement here
    }
    p = path.join(p, candidates[0]);
    stat = fs.statSync(p);
  } else {
    explicitFile = true;
  }
  const ext = path.extname(p).toLowerCase();
  if (!PROJECT_EXTS.includes(ext)) {
    throw new ProjectPathError(`不支持的工程文件类型 "${ext}"（仅支持 ${PROJECT_EXTS.join(' / ')}）：${p}`);
  }
  if (!stat.isFile()) throw new ProjectPathError(`工程路径不是文件：${p}`);
  const wholeFolder = WHOLE_FOLDER_FORMATS.includes(ext);
  return {
    projectFile: p,
    projectDir: wholeFolder ? path.dirname(p) : null,
    kind: wholeFolder ? 'folder' : 'single-file',
    explicitFile
  };
}

function sha256File(absPath) {
  const h = createHash('sha256');
  h.update(fs.readFileSync(absPath));
  return h.digest('hex');
}

function walkFiles(dir, baseDir = dir, acc = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const ent of entries) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(abs, baseDir, acc);
    } else if (ent.isFile()) {
      acc.push(abs);
    }
  }
  return acc;
}

export function fingerprintProject(target) {
  const resolved = resolveProject(target);
  const files = [];
  if (resolved.kind === 'folder') {
    for (const abs of walkFiles(resolved.projectDir)) {
      const st = fs.statSync(abs);
      files.push({
        path: path.relative(resolved.projectDir, abs).split(path.sep).join('/'),
        size: st.size,
        mtime: st.mtime.toISOString(),
        sha256: sha256File(abs)
      });
    }
  } else {
    const st = fs.statSync(resolved.projectFile);
    files.push({
      path: path.basename(resolved.projectFile),
      size: st.size,
      mtime: st.mtime.toISOString(),
      sha256: sha256File(resolved.projectFile)
    });
  }
  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const agg = createHash('sha256');
  let totalBytes = 0;
  for (const f of files) {
    agg.update(`${f.path}:${f.sha256}\n`);
    totalBytes += f.size;
  }
  let eprj3Meta = null;
  if (path.extname(resolved.projectFile).toLowerCase() === '.eprj3') {
    try {
      const meta = JSON.parse(fs.readFileSync(resolved.projectFile, 'utf8'));
      eprj3Meta = {
        name: meta.name !== undefined ? meta.name : null,
        createdAt: meta.created_at !== undefined ? meta.created_at : null,
        updatedAt: meta.updated_at !== undefined ? meta.updated_at : null,
        content: meta.content !== undefined ? meta.content : null
      };
    } catch (e) {
      eprj3Meta = { error: 'eprj3 元数据解析失败：' + e.message };
    }
  }
  return {
    projectFile: resolved.projectFile,
    projectDir: resolved.projectDir,
    kind: resolved.kind,
    folderName: path.basename(resolved.projectDir || path.dirname(resolved.projectFile)),
    fileCount: files.length,
    totalBytes,
    aggregateSha256: agg.digest('hex'),
    files,
    eprj3: eprj3Meta
  };
}
