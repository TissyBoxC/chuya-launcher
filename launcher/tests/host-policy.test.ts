import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  classifyHost,
  isLoopbackOrUnspecifiedHost,
  isPrivateOrReservedHost,
  parseIpv4Number
} from '../src/shared/host-policy'

interface HostPolicyCase {
  host: string
  expect: 'loopback' | 'unspecified' | 'other'
  note: string
}

const fixtureUrl = new URL('./host-policy-cases.json', import.meta.url)
const cases = JSON.parse(readFileSync(fixtureUrl, 'utf8')) as HostPolicyCase[]

describe('shared host policy', () => {
  it('contains a balanced regression fixture with every audit-required form', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40)
    expect(cases.some((entry) => entry.host.includes('::ffff:'))).toBe(true)
    expect(cases.some((entry) => entry.host === '2130706433')).toBe(true)
    expect(cases.some((entry) => entry.host === '0x7f000001')).toBe(true)
    expect(cases.some((entry) => entry.host === 'localhost.')).toBe(true)
    expect(new Set(cases.map((entry) => entry.expect))).toEqual(
      new Set(['loopback', 'unspecified', 'other'])
    )
  })

  for (const entry of cases) {
    it(`classifies ${JSON.stringify(entry.host)} as ${entry.expect} (${entry.note})`, () => {
      expect(classifyHost(entry.host)).toBe(entry.expect)
      expect(isLoopbackOrUnspecifiedHost(entry.host)).toBe(entry.expect !== 'other')
    })
  }

  it('rejects malformed and empty hostnames without throwing', () => {
    for (const value of ['', '   ', ':::', '1::2::3', '1.2.3.4.5', '0x', '999999999999']) {
      expect(classifyHost(value)).toBe('other')
      expect(isLoopbackOrUnspecifiedHost(value)).toBe(false)
    }
  })

  it('parses legacy IPv4 forms exactly once and rejects overflow', () => {
    expect(parseIpv4Number('2130706433')).toBe(0x7f000001)
    expect(parseIpv4Number('0x7f000001')).toBe(0x7f000001)
    expect(parseIpv4Number('0177.0.0.1')).toBe(0x7f000001)
    expect(parseIpv4Number('127.1')).toBe(0x7f000001)
    expect(parseIpv4Number('4294967296')).toBeNull()
    expect(parseIpv4Number('256.0.0.1')).toBeNull()
  })

  it('rejects loopback, unspecified, private and reserved main-process targets', () => {
    for (const host of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.1.1',
      '100.64.0.1',
      '192.0.2.5',
      '198.18.0.1',
      '203.0.113.7',
      'fc00::1',
      'fe80::1',
      '2001:db8::1',
      '::ffff:192.168.1.1',
      '::ffff:0:192.168.1.1',
      '::ffff:0:10.0.0.1',
      '::ffff:0:172.16.0.1',
      '::ffff:0:169.254.1.1',
      'mc.local',
      'service.internal'
    ]) {
      expect(isPrivateOrReservedHost(host), host).toBe(true)
    }
    for (const host of [
      'mc.chuya.example',
      'localhost.example.com',
      '8.8.8.8',
      '2001:4860:4860::8888',
      '::ffff:0:8.8.8.8'
    ]) {
      expect(isPrivateOrReservedHost(host), host).toBe(false)
    }
  })
})

