import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, createReadStream, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execSilent } from './base';

const mirror = 'https://registry.npmmirror.com/-/binary/bun/'
const windows = process.platform == 'win32'
const versions = new Intl.Collator('en', { numeric: true })

function download(url: string, ...args: string[]) {
	return execFileSync('curl', ['-q', '-fsSL', '--retry', '2', url, ...args], {
		encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
	})
}

export async function installBun() {
	const entries: { name: string }[] = JSON.parse(download(mirror))
	const releases = entries.map(entry => entry.name.match(/^bun-v(\d+\.\d+\.\d+)\/$/)?.[1]).filter(v => v != null)
	const version = releases.sort(versions.compare).at(-1)
	if (!version) throw new Error('No stable Bun release found on npmmirror')

	const bin = join(process.env.BUN_INSTALL || join(homedir(), '.bun'), 'bin')
	const exe = windows ? 'bun.exe' : 'bun'
	const dest = join(bin, exe)
	const current = execSilent(dest, ['--version'])
	if (current && versions.compare(current, version) >= 0) {
		console.log(`Bun ${current} is already up to date.`)
		return
	}

	const arch = process.arch == 'arm64' ? 'aarch64' : process.arch
	const name = `bun-${windows ? 'windows' : 'darwin'}-${arch}`
	const url = `${mirror}bun-v${version}/`
	const zip = name + '.zip'
	console.log('Downloading', url + zip)
	const sums = download(url + 'SHASUMS256.txt')
	const expected = sums.split(/\r?\n/).find(line => line.endsWith('  ' + zip))?.slice(0, 64)
	if (!expected) throw new Error('Missing checksum for ' + zip)

	mkdirSync(bin, { recursive: true })
	const temp = mkdtempSync(join(bin, '.bun-'))
	try {
		const archive = join(temp, zip)
		download(url + zip, '-o', archive)
		const hash = createHash('sha256')
		for await (const chunk of createReadStream(archive)) hash.update(chunk)
		if (hash.digest('hex') != expected) throw new Error('Checksum mismatch for ' + zip)
		execFileSync('tar', ['-xf', zip, name + '/' + exe], { cwd: temp })
		const staged = join(temp, name, exe)
		if (!windows) chmodSync(staged, 0o755)
		if (execSilent(staged, ['--version']) != version) throw new Error('Failed to verify Bun ' + version)
		renameSync(staged, dest)
	} finally {
		rmSync(temp, { recursive: true, force: true })
	}

	// Bun also sets up bunx when it installs completions.
	const env = { ...process.env, PATH: bin, IS_BUN_AUTO_UPDATE: '1' }
	execFileSync(dest, ['completions'], { env, stdio: 'pipe' })
	console.log(`Installed Bun ${version} at ${dest}`)
}
