import type { EntryRow } from '@/data/types'

export const MODULE = 'route'
export const ENTITY = '步行路线'
export const NAME = '步行路线'
export const OPERATION_TERM = "确认路线"
export const FIELDS = ["起始点位", "终止点位", "路段长度", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["起始点位", "终止点位", "路段长度"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认路线": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

// 已撤回的路线不能被重新确认：旧交付包里的路线不得借任何动作变回可出发路线。
export function guardAction(action: string, row: EntryRow): string | null {
  if (action === OPERATION_TERM && row.status === '已撤回') {
    return `步行路线 ${row['登记编号'] ?? row.id} 已撤回，不能重新确认；如需启用请登记新路线`
  }
  return null
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
