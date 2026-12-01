import type { EntryRow } from '@/data/types'

/** 交接业务的复合对象：交付包、回签、器材凭据。 */

export type LineKind = 'route' | 'gear'

/** 交付包里的一条路线或器材，发出时固化快照，保证事后能按当时内容追查。 */
export type PackageLine = {
  kind: LineKind
  refId: number
  refCode: string
  title: string
  snapshot: EntryRow
}

export type PackageStatus = '已发出' | '已更正' | '已撤回'

export type DeliveryPackage = {
  id: number
  packageNo: string
  version: number
  replacesPackageId: number | null
  shiftId: number
  receiver: string
  issuedAt: string
  status: PackageStatus
  routeLines: PackageLine[]
  gearLines: PackageLine[]
  exportLogId: number | null
  note: string
}

/** 回签里每一条路线/器材的处理去向。 */
export type LineDisposition = '已接收' | '路线已撤回-不生效' | '重复接收-已合并'

export type ReceiptLineResult = {
  kind: LineKind
  refId: number
  refCode: string
  disposition: LineDisposition
  signature: string
  basis: string
}

export type PackageReceipt = {
  id: number
  receiptNo: string
  packageId: number
  packageNo: string
  packageVersion: number
  submittedAt: string
  signer: string
  late: boolean
  routeResults: ReceiptLineResult[]
  gearResults: ReceiptLineResult[]
  summary: string
  exportLogId: number | null
}

export type VoucherStatus = '凭据已开-待核对实物' | '已核对'

/** 器材先于路线接收时，柜台留给接替人的单独器材凭据。 */
export type GearVoucher = {
  id: number
  voucherNo: string
  gearId: number
  gearCode: string
  packageId: number
  packageNo: string
  receiptId: number | null
  receiver: string
  signature: string
  issuedAt: string
  status: VoucherStatus
}

export type HandoverActionResult = {
  ok: boolean
  message: string
  packageId?: number
  receiptId?: number
  voucherId?: number
  duplicate?: boolean
}
