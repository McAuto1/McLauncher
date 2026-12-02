import { createHmac } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CONFIG } from '../shared/config'

/**
 * The join ticket. McLauncher writes it, the companion mod sends it to the server,
 * the Paper plugin checks the signature. Format must match TicketVerifier.java.
 */
export async function writeTicket(gameDir: string, uuid: string, modpackVersion: string): Promise<void> {
  const issued = Math.floor(Date.now() / 1000)
  const cleanUuid = uuid.replace(/-/g, '').toLowerCase()
  const payload = `1|${cleanUuid}|${issued}|${modpackVersion}`
  const sig = createHmac('sha256', CONFIG.ticketSecret).update(payload).digest('hex')
  const dir = join(gameDir, 'config')
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'mclauncher-ticket.json'),
    JSON.stringify({ v: 1, uuid: cleanUuid, issued, modpack: modpackVersion, sig })
  )
}
