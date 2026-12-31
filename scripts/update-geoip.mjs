// Refresh the bundled server-country data (PDDL) independently of the panel build.
import { writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const base = 'https://github.com/sapics/ip-location-db/releases/download/latest'
const ranges = []
for (const version of [4, 6]) {
  const response = await fetch(`${base}/server-country-ipv${version}-num.csv`)
  if (!response.ok) throw new Error(`IPv${version} download failed: ${response.status}`)
  const prefix = version === 4 ? 0xffff00000000n : 0n
  let previousEnd = -1n
  for (const line of (await response.text()).trim().split(/\r?\n/)) {
    const [first, last, code] = line.split(',')
    const start = BigInt(first)
    const end = BigInt(last)
    if (start <= previousEnd || start > end || !/^[A-Z]{2}$/.test(code)) throw new Error(line)
    // Gaps must not inherit the preceding country.
    if (previousEnd >= 0n && start > previousEnd + 1n) ranges.push([prefix + previousEnd + 1n, '--'])
    ranges.push([prefix + start, code])
    previousEnd = end
  }
  ranges.push([prefix + previousEnd + 1n, '--'])
}

// Each record holds a big-endian IPv6 start (IPv4 mapped) and a two-letter code.
// XOR consecutive starts so gzip can compress their shared prefixes.
const data = Buffer.alloc(ranges.length * 18)
let previous = 0n
let offset = 0
for (const [start, code] of ranges) {
  if (start <= previous) throw new Error('Unsorted address ranges')
  data.write((start ^ previous).toString(16).padStart(32, '0'), offset, 16, 'hex')
  data.write(code, offset + 16, 2, 'ascii')
  previous = start
  offset += 18
}
await writeFile(new URL('../src/assets/geoip.bin', import.meta.url), gzipSync(data, { level: 9 }))
