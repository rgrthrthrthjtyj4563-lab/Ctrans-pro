import { DEMO_ACCOUNT_GROUPS, DEMO_ACCOUNT_HINTS, type DemoAccountHint } from "../auth/authProfiles"
import { Tag } from "./StatusTag"
import "./DemoAccountList.css"

const statusColors = {
  未准入: "default",
  准入审核中: "info",
  已准入: "success",
  已停止合作: "default",
  首次激活: "info",
  登录被拦截: "danger",
} as const

interface DemoAccountListProps {
  onSelect: (hint: DemoAccountHint) => void
  currentUserId?: string
  switching?: boolean
}

export function DemoAccountList({ onSelect, currentUserId, switching }: DemoAccountListProps) {
  return (
    <div className="demo-accounts" aria-busy={switching || undefined}>
      {DEMO_ACCOUNT_GROUPS.map(({ key, label, roleName }) => (
        <section key={key}>
          <h3 className="demo-accounts-group">{label}</h3>
          <ul className="demo-accounts-list" role="list">
            {DEMO_ACCOUNT_HINTS.filter((hint) => hint.group === key).map((hint) => (
              <li key={hint.userId}>
                <button
                  type="button"
                  className="demo-accounts-row"
                  disabled={switching || hint.userId === currentUserId}
                  aria-current={hint.userId === currentUserId || undefined}
                  onClick={() => onSelect(hint)}
                >
                  <span>{roleName}</span>
                  <strong>{hint.name}</strong>
                  {hint.demoStatus && (
                    <span className="demo-accounts-status">
                      <Tag label={hint.demoStatus} color={statusColors[hint.demoStatus]} />
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
