import { Socket } from 'node:net'
import type { ServerStatus } from '../shared/config'

function varint(n: number): Buffer {
  const out: number[] = []
  do {
    let b = n & 0x7f
    n >>>= 7
    if (n !== 0) b |= 0x80
    out.push(b)
  } while (n !== 0)
  return Buffer.from(out)
}

function readVarint(buf: Buffer, off: number): [number, number] {
  let num = 0, shift = 0, b: number
  do {
    if (off >= buf.length) throw new RangeError('short')
    b = buf[off++]
    num |= (b & 0x7f) << shift
    shift += 7
  } while (b & 0x80)
  return [num, off]
}

const packet = (id: number, body: Buffer) => {
  const data = Buffer.concat([varint(id), body])
  return Buffer.concat([varint(data.length), data])
}

/** Minecraft "server list ping": online count and up to 12 player names. */
export function pingServer(host: string, port: number, timeoutMs = 4000): Promise<ServerStatus> {
  const offline: ServerStatus = { online: false, players: 0, max: 0, names: [], pingMs: 0 }
  return new Promise((resolve) => {
    const sock = new Socket()
    const start = Date.now()
    let buf = Buffer.alloc(0)
    const finish = (s: ServerStatus) => { sock.destroy(); resolve(s) }
    sock.setTimeout(timeoutMs, () => finish(offline))
    sock.on('error', () => finish(offline))
    sock.connect(port, host, () => {
      const hostBuf = Buffer.from(host, 'utf8')
      const portBuf = Buffer.alloc(2)
      portBuf.writeUInt16BE(port)
      sock.write(packet(0x00, Buffer.concat([varint(-1), varint(hostBuf.length), hostBuf, portBuf, varint(1)])))
      sock.write(packet(0x00, Buffer.alloc(0)))
    })
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      try {
        const [len, o1] = readVarint(buf, 0)
        if (buf.length < o1 + len) return
        const [, o2] = readVarint(buf, o1)
        const [strLen, o3] = readVarint(buf, o2)
        const json = JSON.parse(buf.subarray(o3, o3 + strLen).toString('utf8'))
        finish({
          online: true,
          players: json.players?.online ?? 0,
          max: json.players?.max ?? 0,
          names: (json.players?.sample ?? []).map((p: { name: string }) => p.name),
          pingMs: Date.now() - start
        })
      } catch (e) {
        if (!(e instanceof RangeError)) finish(offline)
      }
    })
  })
}
