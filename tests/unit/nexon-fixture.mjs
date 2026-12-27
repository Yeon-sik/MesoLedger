import { NexonClient } from '../../src/providers/nexonClient'
import { lookup as lookupEquipment } from '../../src/providers/nexonLookup'

export async function lookup(query, key, request) {
  return lookupEquipment(query, new NexonClient(key, request))
}
