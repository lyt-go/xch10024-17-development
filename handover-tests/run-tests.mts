import { listRows, saveRows, writeCollection } from '@/data/local-store'
import { runAction } from '@/api/local-service'
import {
  PACKAGE_KEY,
  RECEIPT_KEY,
  VOUCHER_KEY,
  activePackageOfShift,
  completeShift,
  exportPackageFile,
  findPackage,
  issueCorrection,
  issuePackage,
  listPackages,
  listReceipts,
  listVouchers,
  packagesOfShift,
  receiptsOfShift,
  requestGearVoucher,
  shiftReadiness,
  submitReceipt,
  verifyGearVoucher,
  withdrawPackage,
} from '@/api/handover-service'

type Check = { name: string; pass: boolean; detail: string }
const checks: Check[] = []
function check(name: string, cond: boolean, detail = '') {
  checks.push({ name, pass: Boolean(cond), detail })
  if (!cond) console.error(`  ✗ ${name} ${detail}`)
  else console.log(`  ✓ ${name}`)
}
function section(title: string) {
  console.log(`\n== ${title}`)
}

// ---- 测试数据：北段/南段路线、器材 T8、班次 ----
function seedScenario() {
  const makeRoute = (id: number, code: string, name: string) => ({
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    起始点位: `${name}起点`,
    终止点位: `${name}终点`,
    路段长度: '3.2km',
    登记编号: code,
    负责人: '负责人',
    生效版本: 'v1',
    附注: name,
  })
  saveRows('route', [makeRoute(101, 'ROUT-NORTH', '北段'), makeRoute(102, 'ROUT-SOUTH', '南段')])
  saveRows('gear', [
    {
      id: 201,
      status: '已确认',
      pending: false,
      abnormal: false,
      器材编号: 'T8',
      校准时刻: '2026-11-30 08:00',
      电量记录: '92%',
      登记编号: 'GEAR-T8',
      负责人: '器材管理员',
      生效版本: 'v1',
      附注: '随行器材 T8',
    },
  ])
  saveRows('shift', [
    {
      id: 1,
      status: '待确认',
      pending: true,
      abnormal: false,
      出发人员: '甲',
      接替人员: '乙',
      交接地点: '乙离线驻地',
      登记编号: 'SHIF-0001',
      负责人: '负责人',
      生效版本: 'v1',
      附注: '',
    },
  ])
}

// ============ 场景一：晚到回签 + 器材先接收（单独凭据） ============
section('场景一：旧包晚到回签、北段撤回、T8 先接收开凭据')
seedScenario()

const issue1 = issuePackage({ shiftId: 1, receiver: '乙', routeIds: [101], gearIds: [201] })
check('1. 发出带北段+T8 的交付包', issue1.ok && issue1.packageId === 1, issue1.message)
const v1 = findPackage(1)!
check('1b. 交付包固化路线与器材快照', v1.routeLines[0].refCode === 'ROUT-NORTH' && v1.gearLines[0].refCode === 'GEAR-T8')
const file1 = exportPackageFile(1)
check('1c. 可导出离线交付包文件', 'filename' in file1 && file1.filename === 'PKG-0001-v1-handover.json')

// 负责人撤回北段
const withdrawRoute = await runAction('route', 101, '撤回记录')
check('2. 负责人撤回北段路线', withdrawRoute.ok && listRows('route')[0].status === '已撤回', withdrawRoute.message)

// 撤回的路线不能重新确认（旧包里的北段不得重新变成可出发路线）
const reconfirm = await runAction('route', 101, '确认路线')
check('2b. 已撤回路线无法重新确认', !reconfirm.ok && reconfirm.message.includes('已撤回'), reconfirm.message)
check('2c. 撤回的路线不能再放进交付包', !issuePackage({ shiftId: 1, receiver: '乙', routeIds: [101], gearIds: [] }).ok)

// 发更正版：只换路线，T8 沿用
const correction = issueCorrection(1, { routeIds: [102] })
check('3. 发出更正版（同编号升版本）', correction.ok && correction.packageId === 2, correction.message)
const oldPkg = findPackage(1)!
const v2 = findPackage(2)!
check('3b. 旧包标记为已更正留档', oldPkg.status === '已更正')
check('3c. 更正版状态为已发出', v2.status === '已发出' && v2.version === 2 && v2.packageNo === oldPkg.packageNo)
check('3d. 更正版只换路线（南段）', v2.routeLines[0].refCode === 'ROUT-SOUTH' && v2.routeLines.length === 1)
check('3e. T8 是同一件且不收回', v2.gearLines.length === 1 && v2.gearLines[0].refId === 201)
check('3f. 已更正的旧包不能再发更正', !issueCorrection(1, { routeIds: [102] }).ok)
check('3g. 当前有效包是更正版', activePackageOfShift(1)?.id === 2)

// 乙拿旧回签回来：提交 v1 的回签（晚到）
const receipt1 = submitReceipt(1, '乙')
check('4. 旧包晚到回签可登记', receipt1.ok && receipt1.receiptId === 1, receipt1.message)
const r1 = listReceipts()[0]
check('4b. 回签被识别为晚到', r1.late === true)
const r1Route = r1.routeResults[0]
check('4c. 北段去向：路线已撤回-不生效，不复活', r1Route.disposition === '路线已撤回-不生效' && r1Route.signature === '')
check('4d. T8 在旧回签有乙的实物签名', r1.gearResults[0].disposition === '已接收' && r1.gearResults[0].signature === '乙')

// 器材先接收：柜台开单独凭据
const voucher = requestGearVoucher(1, 201)
check('5. 柜台开具单独器材凭据', voucher.ok && voucher.voucherId === 1 && !voucher.duplicate, voucher.message)
const gv = listVouchers()[0]
check('5b. 凭据状态为待核对实物', gv.status === '凭据已开-待核对实物' && gv.gearCode === 'GEAR-T8')
const voucherAgain = requestGearVoucher(1, 201)
check('5c. 同一件器材不重复接收/重复开凭据', voucherAgain.ok && voucherAgain.duplicate === true && voucherAgain.voucherId === 1, voucherAgain.message)
const verify = verifyGearVoucher(1)
check('5d. 出发前可凭凭据核对实物', verify.ok && listVouchers()[0].status === '已核对', verify.message)

// 乙回班次交接提交更正版回签
const receipt2 = submitReceipt(2, '乙')
check('6. 更正版回签可登记', receipt2.ok, receipt2.message)
const r2 = listReceipts()[1]
check('6b. 更正版回签为按期', r2.late === false)
check('6c. 新路线南段已接收', r2.routeResults[0].disposition === '已接收' && r2.routeResults[0].signature === '乙')
const r2Gear = r2.gearResults[0]
check('6d. T8 重复接收已合并，沿用旧实物签名、无需重签', r2Gear.disposition === '重复接收-已合并' && r2Gear.signature === '乙' && r2Gear.basis.includes('RCPT-0001'))

// 交接核对
const readiness = shiftReadiness(1)
check('7. 新路线与 T8 都有接收依据，核对全部通过', readiness.ready, readiness.checks.map((c) => `${c.label}:${c.pass}`).join('|'))
check('7b. 核对项包含撤回路线拦截说明', readiness.checks.every((c) => !c.detail.includes('不得作为可出发路线') || c.pass === false) === true)

const done = completeShift(1)
check('8. 办完班次交接', done.ok && listRows('shift')[0].status === '已确认', done.message)
const doneAgain = completeShift(1)
check('8b. 重复办完幂等不重复处理', doneAgain.ok && doneAgain.duplicate === true, doneAgain.message)

// 审计追查
const logs = listRows('exportlog').filter((row) => String(row['登记编号']).startsWith('EXPO'))
check('9. 两次交付过程均自动登记交付记录', logs.length >= 4, `共 ${logs.length} 条`)
const oldLog = logs.find((row) => String(row['导出范围']).includes('PKG-0001 v1'))
check('9b. 旧包记录可追到实际路线/接收人/更正结果', Boolean(oldLog && String(oldLog['接收人员']).includes('乙') && String(oldLog['附注']).includes('更正')))
const rcptLog = logs.find((row) => String(row['导出范围']).includes('RCPT-0001'))
check('9c. 晚到回签记录逐条去向可查', Boolean(rcptLog && String(rcptLog['附注']).includes('路线已撤回-不生效') && String(rcptLog['附注']).includes('晚到')))
const lineage = packagesOfShift(1)
check('9d. 交付包谱系两版均可按当时内容追查', lineage.length === 2 && lineage[0].routeLines[0].refCode === 'ROUT-NORTH' && lineage[1].routeLines[0].refCode === 'ROUT-SOUTH')

// ============ 场景二：路线与器材一起交接（不先开凭据，签名沿用） ============
section('场景二：等路线与器材一起交接，原实物签名在更正版继续使用')
// 清掉场景一留下的交接复合对象，保证场景隔离。
writeCollection(PACKAGE_KEY, [])
writeCollection(RECEIPT_KEY, [])
writeCollection(VOUCHER_KEY, [])
saveRows('route', [
  { id: 101, status: '已确认', pending: false, abnormal: false, 起始点位: '北起点', 终止点位: '北终点', 路段长度: '2km', 登记编号: 'ROUT-NORTH', 负责人: '负责人', 生效版本: 'v1', 附注: '北段' },
  { id: 102, status: '已确认', pending: false, abnormal: false, 起始点位: '南起点', 终止点位: '南终点', 路段长度: '4km', 登记编号: 'ROUT-SOUTH', 负责人: '负责人', 生效版本: 'v1', 附注: '南段' },
])
saveRows('gear', [
  { id: 201, status: '已确认', pending: false, abnormal: false, 器材编号: 'T8', 校准时刻: 't', 电量记录: '80%', 登记编号: 'GEAR-T8', 负责人: '管理员', 生效版本: 'v1', 附注: '' },
])
saveRows('shift', [
  { id: 9, status: '待确认', pending: true, abnormal: false, 出发人员: '甲', 接替人员: '乙', 交接地点: '驻地', 登记编号: 'SHIF-0009', 负责人: '负责人', 生效版本: 'v1', 附注: '' },
])
const i1 = issuePackage({ shiftId: 9, receiver: '乙', routeIds: [101], gearIds: [201] })
check('10. 发出初版包', i1.ok, i1.message)
const before = shiftReadiness(9)
check('10b. 无任何接收依据时交接核对不通过', before.ready === false)
const blocked = completeShift(9)
check('10c. 核对未过不能办完班次交接', !blocked.ok && blocked.message.includes('不能办完'), blocked.message)
const rr1 = submitReceipt(i1.packageId!, '乙')
check('11. 初版回签：路线与 T8 均由乙实物签名', rr1.ok)
const c1 = issueCorrection(i1.packageId!, { routeIds: [102] })
check('12. 发更正版只换路线，T8 沿用', c1.ok, c1.message)
const rr2 = submitReceipt(c1.packageId!, '乙')
check('13. 更正版回签免重签器材', rr2.ok)
const r2b = listReceipts().find((r) => r.id === rr2.receiptId)!
check('13b. T8 合并到旧回签的乙签名', r2b.gearResults[0].disposition === '重复接收-已合并' && r2b.gearResults[0].signature === '乙')
check('13c. 本场景没有开具器材凭据', listVouchers().length === 0)
const ready2 = shiftReadiness(9)
check('14. 仅靠回签依据即可通过核对并办完', ready2.ready && completeShift(9).ok, ready2.checks.map((c) => `${c.label}:${c.pass}`).join('|'))

// ============ 场景三：整体撤回 ============
section('场景三：交付包整体撤回')
const w = withdrawPackage(c1.packageId!)
check('15. 可整体撤回交付包', w.ok && findPackage(c1.packageId!)?.status === '已撤回', w.message)
check('15b. 撤回后无有效包，核对不通过', activePackageOfShift(9) === undefined && shiftReadiness(9).ready === false)

// 汇总
const failed = checks.filter((c) => !c.pass)
console.log(`\n结果：${checks.length - failed.length}/${checks.length} 通过`)
if (failed.length) {
  for (const item of failed) console.error(`失败：${item.name} ${item.detail}`)
  process.exit(1)
}
console.log('全部通过')
