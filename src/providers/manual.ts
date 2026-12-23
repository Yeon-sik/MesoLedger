import type { Character, ItemAsset } from '../domain/model'

export type CharacterProfile = Pick<Character, 'name' | 'world' | 'job' | 'level'>
export type EquipmentSnapshot = Pick<ItemAsset, 'name' | 'slot'> & { externalId?: string }
export type ExternalDataImportResult = { profile: CharacterProfile; equipment: EquipmentSnapshot[] }
export interface CharacterDataProvider {
  read(): Promise<ExternalDataImportResult>
}
export class ManualDataProvider implements CharacterDataProvider {
  constructor(
    private readonly input: CharacterProfile,
    private readonly equipment: EquipmentSnapshot[] = [],
  ) {}
  async read() {
    return structuredClone({ profile: this.input, equipment: this.equipment })
  }
}
// Only approved display fields can change. Equipment snapshots are not ledger entries.
export function mapProfile(current: Character, { profile }: ExternalDataImportResult): Character {
  const { name, world, job, level } = profile
  return { ...current, name, world, job, level }
}
