import { UsersRound } from 'lucide-react'
import { useState } from 'react'
import { EntryForm, type EditorProps } from './controls'
import { Paged } from './Pager'
import { importRoster, type RosterRow, type Destination, type Role } from './rosterData'

export type RosterPlan = {
  targets: Record<number, Destination>
  roles: Record<string, Role>
}

export function RosterReview({
  plan,
  selected,
  back,
  ...props
}: EditorProps & {
  plan: RosterPlan
  selected: RosterRow[]
  back: (plan: RosterPlan) => void
}) {
  const [targets, setTargets] = useState(plan.targets)
  const [roles, setRoles] = useState(plan.roles)
  const groups = Array.from(new Set(selected.map((row) => row.character.group)))

  function changeTarget(group: number, change: Partial<Destination>) {
    setTargets({ ...targets, [group]: { ...targets[group], ...change } })
  }

  return (
    <EntryForm
      {...props}
      title="캐릭터 등록 확인"
      submitLabel={selected.length + '명 장부에 등록'}
      apply={() =>
        importRoster(
          props.data,
          selected.map((r) => r.character),
          targets,
          roles,
        )
      }
    >
      <section className="wide roster-review stack">
        <div className="between">
          <strong>
            계정 {groups.length}개 · 선택한 캐릭터 {selected.length}명
          </strong>
          <button type="button" onClick={() => back({ targets, roles })}>
            선택 변경
          </button>
        </div>
        <p className="muted">계정마다 저장할 장부 계정을 확인하세요. 분류는 나중에도 바꿀 수 있습니다.</p>
        {groups.map((group) => {
          const rows = selected.filter((row) => row.character.group === group)
          const target = targets[group]
          const title = '메이플 계정 ' + group
          return (
            <section className="roster-group" aria-label={title} key={group}>
              <h3>
                <UsersRound size={17} aria-hidden />
                {title} <span className="muted">{rows.length}명</span>
              </h3>
              <div className="roster-destination">
                {!!props.data.accounts.length && (
                  <label>
                    장부 계정
                    <select
                      value={target.accountId}
                      onChange={(e) => changeTarget(group, { accountId: e.target.value })}
                    >
                      <option value="">새 계정 만들기</option>
                      {props.data.accounts.map((a) => (
                        <option
                          key={a.id}
                          value={a.id}
                          disabled={groups.some((g) => g !== group && targets[g].accountId === a.id)}
                        >
                          {a.name}
                        </option>
                      ))}
                    </select>
                    {target.accountId && target.accountId === target.suggestedId && (
                      <small className="muted">이미 등록한 캐릭터와 같은 계정입니다.</small>
                    )}
                  </label>
                )}
                {!target.accountId && (
                  <label>
                    새 계정 이름
                    <input
                      required
                      maxLength={40}
                      autoComplete="off"
                      value={target.alias}
                      onChange={(e) => changeTarget(group, { alias: e.target.value })}
                    />
                  </label>
                )}
              </div>
              <Paged rows={rows}>
                {(slice) =>
                  slice.map(({ key, character: c }) => (
                    <div className="roster-row" key={key}>
                      <span className="roster-name">
                        <strong>{c.name}</strong>
                        <small>
                          {c.world} · {c.job} · Lv. {c.level}
                        </small>
                      </span>
                      <select
                        aria-label={c.name + ' 분류'}
                        value={roles[key] ?? '부캐'}
                        onChange={(e) => setRoles({ ...roles, [key]: e.target.value as Role })}
                      >
                        <option>본캐</option>
                        <option>부캐</option>
                        <option>주보캐</option>
                      </select>
                    </div>
                  ))
                }
              </Paged>
            </section>
          )
        })}
      </section>
    </EntryForm>
  )
}
