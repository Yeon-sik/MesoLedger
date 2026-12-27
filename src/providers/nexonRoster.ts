import { z } from 'zod'
import { profileResultSchema } from './equipment'
import { nexonClient } from './nexon'
import { NexonError } from './nexonClient'

const accountList = z.object({
  account_list: z.array(z.object({ character_list: z.array(z.unknown()) })),
})

const { name, job, world, level } = profileResultSchema.shape.profile.shape
const character = z.object({
  character_name: name,
  character_class: job,
  world_name: world,
  character_level: level,
})

export type RosterCharacter = {
  group: number
  name: string
  world: string
  job: string
  level: number
}

// A group number identifies a section of this response only. Never keep account_id or ocid.
export function parseRoster(input: unknown) {
  const response = accountList.safeParse(input)
  if (!response.success) throw new NexonError('넥슨 캐릭터 목록의 응답 형식을 확인할 수 없습니다.')
  const characters: RosterCharacter[] = []
  let invalid = 0
  for (const [index, account] of response.data.account_list.entries()) {
    for (const raw of account.character_list) {
      const result = character.safeParse(raw)
      if (!result.success) {
        invalid++
        continue
      }
      const row = result.data
      characters.push({
        group: index + 1,
        name: row.character_name,
        world: row.world_name,
        job: row.character_class,
        level: row.character_level,
      })
    }
  }
  if (!characters.length && invalid)
    throw new NexonError('닉네임, 월드, 직업, 레벨이 모두 있는 캐릭터가 없습니다.')
  return { characters, invalid }
}

export async function requestRoster(signal: AbortSignal) {
  const client = nexonClient()
  const payload = await client.get('character/list', {}, signal)
  signal.throwIfAborted()
  client.signal.throwIfAborted()
  return parseRoster(payload)
}
