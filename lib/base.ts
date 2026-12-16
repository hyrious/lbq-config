import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';

const defaultExecOptions: ExecFileSyncOptions = {
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'inherit']
}

export function exec(cmd: string, args: readonly string[], options?: ExecFileSyncOptions): string | null {
  try {
    return execFileSync(cmd, args, { ...defaultExecOptions, ...options, encoding: 'utf8' })?.trim() ?? '';
  } catch {
    return null;
  }
}

export function execSilent(cmd: string, args: readonly string[], options?: ExecFileSyncOptions): string | null {
  return exec(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], ...options });
}

export function execOrFail(cmd: string, args: readonly string[], options?: ExecFileSyncOptions): string {
  try {
    return execFileSync(cmd, args, { ...defaultExecOptions, ...options, encoding: 'utf8' })?.trim() ?? '';
  } catch (e) {
    process.exit(e.status || 1);
  }
}

export async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout })

  try {
    const answer = await rl.question(`${question} (Y/n) `)
    return ['y', 'yes', ''].includes(answer.trim().toLowerCase())
  } finally {
    rl.close()
  }
}
export async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

export function bool(argv: string[], flag: string | string[]): boolean {
  if (Array.isArray(flag)) {
    return flag.map(f => bool(argv, f)).reduce((a, b) => a || b)
  }
  if (flag[0] !== '-') {
    flag = flag.length == 1 ? '-' + flag : '--' + flag
  }
  const index = argv.indexOf(flag)
  if (index >= 0) {
    argv.splice(index, 1)
    return true
  }
  return false
}

export function str(argv: string[], flag: string | string[]): string | undefined {
  if (Array.isArray(flag)) {
    for (const f of flag) {
      const v = str(argv, f)
      if (v != null) return v
    }
    return
  }
  if (flag[0] !== '-') {
    flag = flag.length == 1 ? '-' + flag : '--' + flag
  }
  const i = argv.findIndex(arg => arg == flag || arg.startsWith(flag + '='))
  if (i < 0) return
  const arg = argv[i]
  if (arg == flag) {
    const v = argv[i + 1]
    argv.splice(i, v == null ? 1 : 2)
    return v
  }
  argv.splice(i, 1)
  return arg.slice(flag.length + 1)
}

export function editFile(file: string): void {
  const editors = ['subl', 'code', 'edit', 'vim']
  for (const editor of editors) {
    try {
      execFileSync(editor, [file], { stdio: 'inherit' })
      return
    } catch (e) {
      if (e.code != 'ENOENT' || editor == editors.at(-1)) throw e;
    }
  }
}

export function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

export function readDir(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/** Modification time in milliseconds, or Infinity for paths that do not exist. */
export function mtime(file: string): number {
  try {
    return statSync(file).mtimeMs
  } catch {
    return Infinity
  }
}

export function readJson<T>(file: string, defaultValue: T): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return defaultValue
  }
}

export function writeJson(file: string, value: unknown): void {
  const content = JSON.stringify(value, (_, value) => {
    if (value && typeof value == 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    }
    return value
  }, 2) + '\n'
  mkdirSync(dirname(file), { recursive: true })
  if (readFileSync(file, 'utf8') === content) return;
  writeFileSync(file, content)
}

export function truncate(text: string, length: number): string {
  return text.length > length ? text.slice(0, length - 1) + '…' : text
}

// Simplified protobuf reader
export function* readProtobuf(buf: Buffer): Generator<[number, Buffer | number]> {
  let i = 0

  function uint() {
    let n = 0
    for (let shift = 0; shift <= 28; shift += 7) {
      const b = buf.readUInt8(i++)
      n += (b & 127) * 2 ** shift
      if (b < 128 && n <= 0xffffffff) return n
    }
    throw Error('Invalid uint32')
  }

  while (i < buf.length) {
    const tag = uint()
    const id = tag >>> 3

    switch (tag & 7) {
      case 0:
        yield [id, uint()]
        break
      case 2: {
        const size = uint()
        const end = i + size
        if (end > buf.length) throw Error('Truncated field')
        yield [id, buf.subarray(i, end)]
        i = end
        break
      }
      default:
        throw Error('Unsupported tag ' + tag)
    }
  }
}
