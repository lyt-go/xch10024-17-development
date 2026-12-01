import { listRows, readCollection, saveRows, writeCollection } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type {
  DeliveryPackage,
  GearVoucher,
  HandoverActionResult,
  LineDisposition,
  PackageLine,
  PackageReceipt,
  ReceiptLineResult,
} from '@/domain/handover-types'

// 交接业务在同一份 localStorage 里使用三个独立集合键。
export const PACKAGE_KEY = 'handover:packages'
export const RECEIPT_KEY = 'handover:receipts'
export const VOUCHER_KEY = 'handover:vouchers'

function now(): string {
  return new Date().toISOString()
}

function nextId(rows: { id: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

function nextDocNo(prefix: string, rows: { [key: string]: unknown }[], field: string): string {
  const seq = rows.reduce((max, row) => {
    const text = String(row[field] ?? '')
    const matched = text.match(/(\d+)$/)
    return matched ? Math.max(max, Number(matched[1])) : max
  }, 0) + 1
  return `${prefix}-${String(seq).padStart(4, '0')}`
}

function lineTitle(kind: PackageLine['kind'], row: EntryRow): string {
  if (kind === 'route') {
    return `${row['起始点位'] ?? ''}→${row['终止点位'] ?? ''}`
  }
  return String(row['器材编号'] ?? '')
}

function buildLine(kind: PackageLine['kind'], moduleKey: string, refId: number): PackageLine | string {
  const row = listRows(moduleKey).find((item) => Number(item.id) === Number(refId))
  if (!row) {
    return kind === 'route' ? `没有找到编号为 ${refId} 的步行路线` : `没有找到编号为 ${refId} 的随行器材`
  }
  if (row.status === '已撤回') {
    return `${kind === 'route' ? '步行路线' : '随行器材'} ${lineTitle(kind, row)} 已撤回，不能放进交付包`
  }
  const refCode = String(row['登记编号'] ?? row.id)
  return { kind, refId: Number(refId), refCode, title: lineTitle(kind, row), snapshot: JSON.parse(JSON.stringify(row)) }
}

function buildLines(kind: PackageLine['kind'], moduleKey: string, ids: number[]): PackageLine[] | string {
  const lines: PackageLine[] = []
  const seen = new Set<number>()
  for (const refId of ids) {
    const key = Number(refId)
    if (seen.has(key)) continue
    seen.add(key)
    const line = buildLine(kind, moduleKey, key)
    if (typeof line === 'string') return line
    lines.push(line)
  }
  return lines
}

function writeExportLog(values: {
  scope: string
  receiver: string
  note: string
  abnormal?: boolean
}): number {
  const rows = listRows('exportlog')
  const id = nextId(rows)
  const entry: EntryRow = {
    id,
    status: '已确认',
    pending: false,
    abnormal: values.abnormal ?? false,
    导出范围: values.scope,
    接收人员: values.receiver,
    交付时刻: now(),
    登记编号: `EXPO-${String(id).padStart(4, '0')}`,
    负责人: '交接柜台',
    生效版本: 'v1',
    附注: values.note,
  }
  saveRows('exportlog', [...rows, entry])
  return id
}

function updateExportLogNote(id: number, note: string, abnormal: boolean): void {
  const rows = listRows('exportlog')
  const index = rows.findIndex((row) => Number(row.id) === Number(id))
  if (index < 0) return
  rows[index] = { ...rows[index], 附注: note, abnormal }
  saveRows('exportlog', rows)
}

function scopeText(pkg: DeliveryPackage): string {
  const routes = pkg.routeLines.map((line) => `${line.refCode} ${line.title}`).join('；')
  const gears = pkg.gearLines.map((line) => `${line.refCode} ${line.title}`).join('；')
  return `路线交付包 ${pkg.packageNo} v${pkg.version}（路线：${routes || '无'}；随行器材：${gears || '无'}）`
}

export function listPackages(): DeliveryPackage[] {
  return readCollection<DeliveryPackage>(PACKAGE_KEY)
}

export function listReceipts(): PackageReceipt[] {
  return readCollection<PackageReceipt>(RECEIPT_KEY)
}

export function listVouchers(): GearVoucher[] {
  return readCollection<GearVoucher>(VOUCHER_KEY)
}

export function findPackage(packageId: number): DeliveryPackage | undefined {
  return listPackages().find((pkg) => Number(pkg.id) === Number(packageId))
}

/** 同一班次的交付包谱系：初版 → 更正版，供回签与交接核对按谱系追查。 */
export function packagesOfShift(shiftId: number): DeliveryPackage[] {
  return listPackages()
    .filter((pkg) => Number(pkg.shiftId) === Number(shiftId))
    .sort((a, b) => a.version - b.version)
}

export function activePackageOfShift(shiftId: number): DeliveryPackage | undefined {
  const lineage = packagesOfShift(shiftId)
  return [...lineage].reverse().find((pkg) => pkg.status === '已发出')
}

export type IssueInput = {
  shiftId: number
  receiver: string
  routeIds: number[]
  gearIds: number[]
  note?: string
}

export function issuePackage(input: IssueInput): HandoverActionResult {
  const receiver = input.receiver.trim()
  if (!receiver) return { ok: false, message: '缺少接替人（接收人员）' }
  const shift = listRows('shift').find((row) => Number(row.id) === Number(input.shiftId))
  if (!shift) return { ok: false, message: `没有找到编号为 ${input.shiftId} 的班次交接` }
  if (!input.routeIds.length) return { ok: false, message: '交付包至少要包含一条步行路线' }

  const routeLines = buildLines('route', 'route', input.routeIds)
  if (typeof routeLines === 'string') return { ok: false, message: routeLines }
  const gearLines = buildLines('gear', 'gear', input.gearIds)
  if (typeof gearLines === 'string') return { ok: false, message: gearLines }

  const packages = listPackages()
  const pkg: DeliveryPackage = {
    id: nextId(packages),
    packageNo: nextDocNo('PKG', packages, 'packageNo'),
    version: 1,
    replacesPackageId: null,
    shiftId: Number(input.shiftId),
    receiver,
    issuedAt: now(),
    status: '已发出',
    routeLines,
    gearLines,
    exportLogId: null,
    note: input.note?.trim() ?? '',
  }
  const exportLogId = writeExportLog({
    scope: scopeText(pkg),
    receiver,
    note: `交付包 ${pkg.packageNo} v1 已发出，关联班次 SHIF-${String(input.shiftId).padStart(4, '0')}；回签处理结果待登记。`,
  })
  pkg.exportLogId = exportLogId
  writeCollection(PACKAGE_KEY, [...packages, pkg])
  return { ok: true, message: `交付包 ${pkg.packageNo} v1 已发出并导出，接收人 ${receiver}`, packageId: pkg.id }
}

/**
 * 更正包只换路线：新包沿用旧包编号并升版本，器材默认原样带出（同一件、不收回）。
 * 旧包标记为「已更正」永久留档，不会再被当作可出发的路线来源。
 */
export function issueCorrection(
  packageId: number,
  input: { routeIds: number[]; gearIds?: number[]; note?: string },
): HandoverActionResult {
  const packages = listPackages()
  const oldIndex = packages.findIndex((pkg) => Number(pkg.id) === Number(packageId))
  if (oldIndex < 0) return { ok: false, message: `没有找到编号为 ${packageId} 的交付包` }
  const old = packages[oldIndex]
  if (old.status !== '已发出') {
    return { ok: false, message: `交付包 ${old.packageNo} 当前为「${old.status}」，不能再发更正版` }
  }
  if (!input.routeIds.length) return { ok: false, message: '更正版至少要包含一条步行路线' }

  const routeLines = buildLines('route', 'route', input.routeIds)
  if (typeof routeLines === 'string') return { ok: false, message: routeLines }
  // 更正包只换路线：未显式指定器材时，旧包器材原样带出，保持同一件、不收回。
  const gearIds = input.gearIds && input.gearIds.length ? input.gearIds : old.gearLines.map((line) => line.refId)
  const gearLines = buildLines('gear', 'gear', gearIds)
  if (typeof gearLines === 'string') return { ok: false, message: gearLines }

  packages[oldIndex] = { ...old, status: '已更正' }
  const pkg: DeliveryPackage = {
    id: nextId(packages),
    packageNo: old.packageNo,
    version: old.version + 1,
    replacesPackageId: old.id,
    shiftId: old.shiftId,
    receiver: old.receiver,
    issuedAt: now(),
    status: '已发出',
    routeLines,
    gearLines,
    exportLogId: null,
    note: input.note?.trim() ?? `更正 ${old.packageNo} v${old.version}，仅更换步行路线，随行器材沿用旧包`,
  }
  const exportLogId = writeExportLog({
    scope: scopeText(pkg),
    receiver: pkg.receiver,
    note: `更正版交付包 ${pkg.packageNo} v${pkg.version} 已发出，替代 v${old.version}；旧包路线不再作为可出发路线，器材为同一件不收回。回签处理结果待登记。`,
  })
  pkg.exportLogId = exportLogId
  writeCollection(PACKAGE_KEY, [...packages, pkg])
  if (old.exportLogId) {
    updateExportLogNote(old.exportLogId, `交付包 ${old.packageNo} v${old.version} 已被 v${pkg.version} 更正替代，旧包路线留档停用。`, true)
  }
  return { ok: true, message: `更正版 ${pkg.packageNo} v${pkg.version} 已发出，旧版路线已停用，器材沿用`, packageId: pkg.id }
}

export function withdrawPackage(packageId: number): HandoverActionResult {
  const packages = listPackages()
  const index = packages.findIndex((pkg) => Number(pkg.id) === Number(packageId))
  if (index < 0) return { ok: false, message: `没有找到编号为 ${packageId} 的交付包` }
  const pkg = packages[index]
  if (pkg.status === '已撤回') return { ok: false, message: `交付包 ${pkg.packageNo} 已是撤回状态` }
  packages[index] = { ...pkg, status: '已撤回' }
  writeCollection(PACKAGE_KEY, packages)
  if (pkg.exportLogId) {
    updateExportLogNote(pkg.exportLogId, `交付包 ${pkg.packageNo} v${pkg.version} 已整体撤回，包内路线不得作为可出发路线。`, true)
  }
  return { ok: true, message: `交付包 ${pkg.packageNo} v${pkg.version} 已撤回，留档可查` }
}

function priorGearReceipt(shiftId: number, gearId: number, excludeReceiptId?: number): PackageReceipt | undefined {
  return listReceipts().find((receipt) =>
    Number(receipt.packageId) !== Number(excludeReceiptId ?? -1) &&
    Number(listPackages().find((pkg) => Number(pkg.id) === Number(receipt.packageId))?.shiftId ?? -1) === Number(shiftId) &&
    receipt.gearResults.some((result) => Number(result.refId) === Number(gearId) && result.disposition === '已接收'),
  )
}

function voucherForGear(gearId: number): GearVoucher | undefined {
  return listVouchers().find((voucher) => Number(voucher.gearId) === Number(gearId))
}

/**
 * 登记回签：逐条给出明确去向。
 * - 路线已在步行路线模块撤回的，记「路线已撤回-不生效」，绝不重新变成可出发路线；
 * - 同一件器材在本班次已有实物接收记录的，记「重复接收-已合并」，沿用原实物签名，不重复接收；
 * - 回签针对的包若已更正/撤回，标记为晚到回签。
 */
export function submitReceipt(packageId: number, signerInput: string): HandoverActionResult {
  const signer = signerInput.trim()
  if (!signer) return { ok: false, message: '缺少回签签名（接替人）' }
  const packages = listPackages()
  const pkg = packages.find((item) => Number(item.id) === Number(packageId))
  if (!pkg) return { ok: false, message: `没有找到编号为 ${packageId} 的交付包` }

  const routeResults: ReceiptLineResult[] = pkg.routeLines.map((line) => {
    const current = listRows('route').find((row) => Number(row.id) === Number(line.refId))
    if (current?.status === '已撤回') {
      return {
        kind: 'route',
        refId: line.refId,
        refCode: line.refCode,
        disposition: '路线已撤回-不生效',
        signature: '',
        basis: '负责人已撤回该路线，晚到回签不使其恢复，旧包路线留档停用',
      }
    }
    return {
      kind: 'route',
      refId: line.refId,
      refCode: line.refCode,
      disposition: '已接收',
      signature: signer,
      basis: `接替人 ${signer} 回签确认接收（包内快照：${line.title}）`,
    }
  })

  const gearResults: ReceiptLineResult[] = pkg.gearLines.map((line) => {
    const prior = priorGearReceipt(pkg.shiftId, line.refId)
    if (prior) {
      const oldResult = prior.gearResults.find((result) => Number(result.refId) === Number(line.refId))
      const voucher = voucherForGear(line.refId)
      return {
        kind: 'gear',
        refId: line.refId,
        refCode: line.refCode,
        disposition: '重复接收-已合并',
        signature: oldResult?.signature ?? prior.signer,
        basis: `同一件器材已在回签 ${prior.receiptNo} 由 ${prior.signer} 实物签名接收${voucher ? `，器材凭据 ${voucher.voucherNo}` : ''}；本回签沿用原签名，不重复接收`,
      }
    }
    return {
      kind: 'gear',
      refId: line.refId,
      refCode: line.refCode,
      disposition: '已接收',
      signature: signer,
      basis: `接替人 ${signer} 对实物签名接收（包内快照：${line.title}）`,
    }
  })

  const late = pkg.status !== '已发出'
  const receipts = listReceipts()
  const receipt: PackageReceipt = {
    id: nextId(receipts),
    receiptNo: nextDocNo('RCPT', receipts, 'receiptNo'),
    packageId: pkg.id,
    packageNo: pkg.packageNo,
    packageVersion: pkg.version,
    submittedAt: now(),
    signer,
    late,
    routeResults,
    gearResults,
    summary: '',
    exportLogId: null,
  }
  const withdrawnCount = routeResults.filter((item) => item.disposition === '路线已撤回-不生效').length
  const mergedCount = gearResults.filter((item) => item.disposition === '重复接收-已合并').length
  const receivedGearCount = gearResults.length - mergedCount
  receipt.summary = [
    late ? `晚到回签（交付包当前状态：${pkg.status}）` : '按期回签',
    `路线接收 ${routeResults.length - withdrawnCount} 条、撤回不生效 ${withdrawnCount} 条`,
    `器材新接收 ${receivedGearCount} 件、重复合并 ${mergedCount} 件`,
  ].join('；')

  const exportLogId = writeExportLog({
    scope: `回签 ${receipt.receiptNo}（交付包 ${pkg.packageNo} v${pkg.version}）`,
    receiver: signer,
    note: `${receipt.summary}。逐条去向：${[...routeResults, ...gearResults]
      .map((item) => `${item.refCode} ${item.disposition}`)
      .join('；')}`,
    abnormal: withdrawnCount > 0 || late,
  })
  receipt.exportLogId = exportLogId
  writeCollection(RECEIPT_KEY, [...receipts, receipt])

  if (pkg.exportLogId) {
    updateExportLogNote(
      pkg.exportLogId,
      `交付包 ${pkg.packageNo} v${pkg.version} 关联接收人 ${pkg.receiver}；回签 ${receipt.receiptNo}（${late ? '晚到' : '按期'}）处理结果：${receipt.summary}`,
      withdrawnCount > 0 || late,
    )
  }
  return {
    ok: true,
    message: `回签 ${receipt.receiptNo} 已登记：${receipt.summary}`,
    receiptId: receipt.id,
  }
}

export function receiptsOfShift(shiftId: number): PackageReceipt[] {
  const packageIds = new Set(packagesOfShift(shiftId).map((pkg) => pkg.id))
  return listReceipts()
    .filter((receipt) => packageIds.has(Number(receipt.packageId)))
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
}

/**
 * 随行器材柜台：凭回签办理器材接收。
 * 首次接收开具单独的器材凭据；同一件器材再次办理时只返回原凭据，绝不接收两次。
 */
export function requestGearVoucher(receiptId: number, gearId: number): HandoverActionResult {
  const receipt = listReceipts().find((item) => Number(item.id) === Number(receiptId))
  if (!receipt) return { ok: false, message: `没有找到编号为 ${receiptId} 的回签` }
  const result = receipt.gearResults.find((item) => Number(item.refId) === Number(gearId))
  if (!result) return { ok: false, message: '该回签里没有这件器材的接收记录' }

  const existing = voucherForGear(gearId)
  if (existing) {
    return {
      ok: true,
      duplicate: true,
      voucherId: existing.id,
      message: `器材 ${existing.gearCode} 已开具有效凭据 ${existing.voucherNo}，同一件器材不重复接收`,
    }
  }
  if (result.disposition === '重复接收-已合并') {
    return { ok: false, message: '该器材在本回签中为重复接收合并项，原始实物签名已随旧回签保留，无需另开凭据' }
  }
  const pkg = findPackage(receipt.packageId)
  const vouchers = listVouchers()
  const voucher: GearVoucher = {
    id: nextId(vouchers),
    voucherNo: nextDocNo('GVCH', vouchers, 'voucherNo'),
    gearId: Number(gearId),
    gearCode: result.refCode,
    packageId: receipt.packageId,
    packageNo: receipt.packageNo,
    receiptId: receipt.id,
    receiver: receipt.signer,
    signature: result.signature,
    issuedAt: now(),
    status: '凭据已开-待核对实物',
  }
  writeCollection(VOUCHER_KEY, [...vouchers, voucher])
  return {
    ok: true,
    voucherId: voucher.id,
    message: `器材凭据 ${voucher.voucherNo} 已开具给 ${voucher.receiver}，出发前凭此核对实物 ${voucher.gearCode}`,
  }
}

/** 出发前核对实物：凭据从待核对变为已核对。 */
export function verifyGearVoucher(voucherId: number): HandoverActionResult {
  const vouchers = listVouchers()
  const index = vouchers.findIndex((item) => Number(item.id) === Number(voucherId))
  if (index < 0) return { ok: false, message: `没有找到编号为 ${voucherId} 的器材凭据` }
  if (vouchers[index].status === '已核对') {
    return { ok: true, duplicate: true, voucherId, message: `凭据 ${vouchers[index].voucherNo} 已核对过，无需重复核对` }
  }
  vouchers[index] = { ...vouchers[index], status: '已核对' }
  writeCollection(VOUCHER_KEY, vouchers)
  return { ok: true, voucherId, message: `凭据 ${vouchers[index].voucherNo} 实物核对完成` }
}

export type ReadinessCheck = { label: string; pass: boolean; detail: string }

export type ShiftReadiness = {
  shiftId: number
  ready: boolean
  checks: ReadinessCheck[]
}

/** 班次交接办完前的核对：新路线与每一件器材都要有接收依据，撤回路线不得混入。 */
export function shiftReadiness(shiftId: number): ShiftReadiness {
  const active = activePackageOfShift(shiftId)
  const checks: ReadinessCheck[] = []
  if (!active) {
    checks.push({ label: '有效交付包', pass: false, detail: '该班次没有处于「已发出」状态的交付包' })
    return { shiftId: Number(shiftId), ready: false, checks }
  }
  checks.push({
    label: '有效交付包',
    pass: true,
    detail: `${active.packageNo} v${active.version} 为当前有效版本`,
  })

  const receipts = receiptsOfShift(shiftId)
  const receivedRouteCodes = new Set(
    receipts.flatMap((receipt) =>
      receipt.routeResults.filter((item) => item.disposition === '已接收').map((item) => item.refCode),
    ),
  )
  for (const line of active.routeLines) {
    const current = listRows('route').find((row) => Number(row.id) === Number(line.refId))
    const withdrawn = current?.status === '已撤回'
    checks.push({
      label: `路线 ${line.refCode}`,
      pass: !withdrawn && receivedRouteCodes.has(line.refCode),
      detail: withdrawn
        ? '该路线已撤回，不得作为可出发路线'
        : receivedRouteCodes.has(line.refCode)
          ? '已有回签接收依据'
          : '尚缺回签接收依据',
    })
  }

  for (const line of active.gearLines) {
    const received = receipts.some((receipt) =>
      receipt.gearResults.some((item) => Number(item.refId) === Number(line.refId) && item.disposition === '已接收'),
    )
    const voucher = voucherForGear(line.refId)
    const pass = received || Boolean(voucher)
    checks.push({
      label: `器材 ${line.refCode}`,
      pass,
      detail: voucher
        ? `器材凭据 ${voucher.voucherNo}（${voucher.status}），签名 ${voucher.signature}`
        : received
          ? '回签已有实物签名接收依据'
          : '尚缺接收依据（回签签名或器材凭据）',
    })
  }
  return { shiftId: Number(shiftId), ready: checks.every((check) => check.pass), checks }
}

/** 班次页「办完班次交接」：全部核对项通过才允许确认。 */
export function completeShift(shiftId: number): HandoverActionResult {
  const readiness = shiftReadiness(shiftId)
  if (!readiness.ready) {
    const failed = readiness.checks.filter((check) => !check.pass).map((check) => `${check.label}：${check.detail}`)
    return { ok: false, message: `班次交接还不能办完——${failed.join('；')}` }
  }
  const rows = listRows('shift')
  const index = rows.findIndex((row) => Number(row.id) === Number(shiftId))
  if (index < 0) return { ok: false, message: `没有找到编号为 ${shiftId} 的班次交接` }
  const row = rows[index]
  if (row.status === '已确认') return { ok: true, duplicate: true, message: '该班次交接已确认，无需重复办理' }
  rows[index] = { ...row, status: '已确认', pending: false, abnormal: false }
  saveRows('shift', rows)
  return { ok: true, message: `班次交接 SHIF-${String(shiftId).padStart(4, '0')} 已办完` }
}

/** 导出交付包文件：路线与器材的当时快照一并带出，供离线交给接替人。 */
export function exportPackageFile(packageId: number): { filename: string; content: string } | HandoverActionResult {
  const pkg = findPackage(packageId)
  if (!pkg) return { ok: false, message: `没有找到编号为 ${packageId} 的交付包` }
  const filename = `${pkg.packageNo}-v${pkg.version}-handover.json`
  const content = JSON.stringify(
    {
      packageNo: pkg.packageNo,
      version: pkg.version,
      status: pkg.status,
      shiftId: pkg.shiftId,
      receiver: pkg.receiver,
      issuedAt: pkg.issuedAt,
      replaces: pkg.replacesPackageId,
      routes: pkg.routeLines.map((line) => line.snapshot),
      gear: pkg.gearLines.map((line) => line.snapshot),
      note: pkg.note,
    },
    null,
    2,
  )
  return { filename, content }
}

export function downloadPackageFile(packageId: number): HandoverActionResult {
  const file = exportPackageFile(packageId)
  if ('ok' in file) return file
  const blob = new Blob([file.content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
  return { ok: true, message: `交付包文件 ${file.filename} 已导出` }
}

export function gearReceivedCodesOfShift(shiftId: number): Set<string> {
  const codes = new Set<string>()
  for (const receipt of receiptsOfShift(shiftId)) {
    for (const result of receipt.gearResults) {
      if (result.disposition === '已接收') codes.add(result.refCode)
    }
  }
  for (const voucher of listVouchers()) {
    if (packagesOfShift(shiftId).some((pkg) => Number(pkg.id) === Number(voucher.packageId))) {
      codes.add(voucher.gearCode)
    }
  }
  return codes
}

export type { LineDisposition }
