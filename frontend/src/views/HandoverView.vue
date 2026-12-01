<template>
  <section class="page" data-module="handover">
    <header class="page-head">
      <div>
        <h2>路线交付包</h2>
        <p class="page-desc">
          把步行路线和随行器材打成一个交付包导出给接替人；更正版只换路线，器材为同一件且不收回，旧包永久留档。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-issue" type="button" @click="openIssue">登记交付包</button>
      </div>
    </header>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">交付包总数</span>
        <strong class="stat-value">{{ packages.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已发出（当前有效）</span>
        <strong class="stat-value">{{ packages.filter((pkg) => pkg.status === '已发出').length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已更正/已撤回留档</span>
        <strong class="stat-value">{{ packages.filter((pkg) => pkg.status !== '已发出').length }}</strong>
      </article>
    </div>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th>交付包编号</th>
          <th>版本</th>
          <th>关联班次</th>
          <th>接收人员</th>
          <th>发出时刻</th>
          <th>当前状态</th>
          <th>路线清单</th>
          <th>器材清单</th>
          <th>处理结果</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="pkg in packages"
          :key="pkg.id"
          :data-testid="`package-row-${pkg.id}`"
          :data-status="pkg.status"
        >
          <td>{{ pkg.packageNo }}</td>
          <td>v{{ pkg.version }}<span v-if="pkg.replacesPackageId" class="muted">（替代 #{{ pkg.replacesPackageId }}）</span></td>
          <td>SHIF-{{ String(pkg.shiftId).padStart(4, '0') }}</td>
          <td>{{ pkg.receiver }}</td>
          <td>{{ pkg.issuedAt }}</td>
          <td>{{ pkg.status }}</td>
          <td>
            <span v-for="line in pkg.routeLines" :key="line.refId" class="chip">{{ line.refCode }} {{ line.title }}</span>
          </td>
          <td>
            <span v-for="line in pkg.gearLines" :key="line.refId" class="chip">{{ line.refCode }} {{ line.title }}</span>
            <span v-if="!pkg.gearLines.length" class="muted">无</span>
          </td>
          <td>{{ resultOf(pkg) }}</td>
          <td class="row-actions">
            <button class="link" type="button" :data-testid="`export-package-${pkg.id}`" @click="onDownload(pkg.id)">
              导出交付包
            </button>
            <button class="link" type="button" :data-testid="`detail-package-${pkg.id}`" @click="toggleDetail(pkg.id)">
              {{ expanded === pkg.id ? '收起明细' : '查看明细' }}
            </button>
            <button
              v-if="pkg.status === '已发出'"
              class="link"
              type="button"
              :data-testid="`correct-package-${pkg.id}`"
              @click="openCorrect(pkg.id)"
            >
              发更正版
            </button>
            <button
              v-if="pkg.status === '已发出'"
              class="link"
              type="button"
              :data-testid="`withdraw-package-${pkg.id}`"
              @click="onWithdraw(pkg.id)"
            >
              撤回交付包
            </button>
          </td>
        </tr>
        <tr v-if="!packages.length">
          <td colspan="10" class="empty-state">暂无交付包，先登记一个包含步行路线与随行器材的交付包</td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="expandedPackage" class="handover-panel detail-panel" data-testid="package-detail">
      <h3>{{ expandedPackage.packageNo }} v{{ expandedPackage.version }} 明细（发出时固化快照）</h3>
      <div class="detail-grid">
        <div class="panel-block">
          <h4>步行路线快照</h4>
          <ul class="snapshot-list">
            <li v-for="line in expandedPackage.routeLines" :key="line.refId" :data-testid="`detail-route-${line.refId}`">
              <strong>{{ line.refCode }} {{ line.title }}</strong>
              <span>状态：{{ line.snapshot.status }}；长度：{{ line.snapshot['路段长度'] ?? '—' }}</span>
            </li>
          </ul>
        </div>
        <div class="panel-block">
          <h4>随行器材快照</h4>
          <ul class="snapshot-list">
            <li v-for="line in expandedPackage.gearLines" :key="line.refId" :data-testid="`detail-gear-${line.refId}`">
              <strong>{{ line.refCode }} {{ line.title }}</strong>
              <span>状态：{{ line.snapshot.status }}；校准：{{ line.snapshot['校准时刻'] ?? '—' }}</span>
            </li>
            <li v-if="!expandedPackage.gearLines.length" class="muted">本包无器材</li>
          </ul>
        </div>
      </div>
      <div class="panel-block">
        <h4>回签记录与逐条去向</h4>
        <ul v-if="receiptsOf(expandedPackage.id).length" class="receipt-history">
          <li v-for="receipt in receiptsOf(expandedPackage.id)" :key="receipt.id" :data-testid="`detail-receipt-${receipt.id}`">
            <strong>{{ receipt.receiptNo }}（{{ receipt.late ? '晚到回签' : '按期回签' }}，签名：{{ receipt.signer }}，{{ receipt.submittedAt }}）</strong>
            <span
              v-for="result in [...receipt.routeResults, ...receipt.gearResults]"
              :key="`${result.kind}-${result.refId}`"
              class="disposition"
              :data-disposition="result.disposition"
            >
              {{ result.refCode }} → {{ result.disposition }}<template v-if="result.signature">（签名：{{ result.signature }}）</template>
            </span>
            <p class="muted">{{ receipt.summary }}</p>
          </li>
        </ul>
        <p v-else class="muted">暂无回签，接替人回来后到「班次交接」页提交</p>
      </div>
    </div>

    <div v-if="showIssue" class="modal-backdrop" data-testid="issue-modal">
      <form class="modal" @submit.prevent="submitIssue">
        <h3>登记路线交付包</h3>
        <label class="create-field">
          <span>关联班次交接</span>
          <select v-model="issue.shiftId" data-testid="issue-shift" required @change="onShiftChange">
            <option value="" disabled>选择班次</option>
            <option v-for="shift in shifts" :key="String(shift.id)" :value="Number(shift.id)">
              SHIF-{{ String(shift.id).padStart(4, '0') }}（出发：{{ shift['出发人员'] }} / 接替：{{ shift['接替人员'] }}）
            </option>
          </select>
        </label>
        <label class="create-field">
          <span>接收人员（接替人）</span>
          <input v-model="issue.receiver" data-testid="issue-receiver" required />
        </label>
        <fieldset class="pick-fieldset">
          <legend>步行路线（至少一条，已撤回不可选）</legend>
          <label v-for="route in availableRoutes" :key="String(route.id)" class="pick-item">
            <input type="checkbox" :value="Number(route.id)" v-model="issue.routeIds" :data-testid="`pick-route-${route.id}`" />
            {{ route['登记编号'] }} {{ route['起始点位'] }}→{{ route['终止点位'] }}（{{ route.status }}）
          </label>
        </fieldset>
        <fieldset class="pick-fieldset">
          <legend>随行器材（可多选，已撤回不可选）</legend>
          <label v-for="gear in availableGears" :key="String(gear.id)" class="pick-item">
            <input type="checkbox" :value="Number(gear.id)" v-model="issue.gearIds" :data-testid="`pick-gear-${gear.id}`" />
            {{ gear['登记编号'] }} {{ gear['器材编号'] }}（{{ gear.status }}）
          </label>
        </fieldset>
        <label class="create-field">
          <span>附注</span>
          <input v-model="issue.note" data-testid="issue-note" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showIssue = false">取消</button>
          <button class="btn primary" data-testid="submit-issue" type="submit">发出并导出交付包</button>
        </div>
      </form>
    </div>

    <div v-if="correctTarget" class="modal-backdrop" data-testid="correct-modal">
      <form class="modal" @submit.prevent="submitCorrect">
        <h3>发更正版 · {{ correctTarget.packageNo }} v{{ correctTarget.version + 1 }}</h3>
        <p class="panel-desc">更正包只换路线；随行器材默认原样带出（同一件、不收回），旧回签上的器材实物签名继续有效。</p>
        <fieldset class="pick-fieldset">
          <legend>更正后的步行路线（至少一条）</legend>
          <label v-for="route in availableRoutes" :key="String(route.id)" class="pick-item">
            <input type="checkbox" :value="Number(route.id)" v-model="correctRouteIds" :data-testid="`correct-route-${route.id}`" />
            {{ route['登记编号'] }} {{ route['起始点位'] }}→{{ route['终止点位'] }}（{{ route.status }}）
          </label>
        </fieldset>
        <div class="page-actions">
          <button class="btn" type="button" @click="correctTarget = null">取消</button>
          <button class="btn primary" data-testid="submit-correct" type="submit">发出更正版</button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ packages.length }} 个交付包</span>
      <span v-if="message" class="error-text">{{ message }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  downloadPackageFile,
  issueCorrection,
  issuePackage,
  listPackages,
  listReceipts,
  withdrawPackage,
} from '@/api/handover-service'
import type { DeliveryPackage } from '@/domain/handover-types'

const packages = ref<DeliveryPackage[]>([])
const receipts = ref(listReceipts())
const shifts = ref<EntryRow[]>([])
const routes = ref<EntryRow[]>([])
const gears = ref<EntryRow[]>([])
const message = ref('')
const expanded = ref<number | null>(null)

const showIssue = ref(false)
const issue = ref({ shiftId: '' as number | '', receiver: '', routeIds: [] as number[], gearIds: [] as number[], note: '' })

const correctTarget = ref<DeliveryPackage | null>(null)
const correctRouteIds = ref<number[]>([])

const availableRoutes = computed(() => routes.value.filter((row) => row.status !== '已撤回'))
const availableGears = computed(() => gears.value.filter((row) => row.status !== '已撤回'))

const expandedPackage = computed(() => packages.value.find((pkg) => pkg.id === expanded.value) ?? null)

function reload() {
  packages.value = listPackages()
  receipts.value = listReceipts()
  shifts.value = listRows('shift')
  routes.value = listRows('route')
  gears.value = listRows('gear')
}

onMounted(reload)

function resultOf(pkg: DeliveryPackage): string {
  const related = receipts.value.filter((receipt) => receipt.packageId === pkg.id)
  if (!related.length) return pkg.status === '已发出' ? '已发出，等待回签' : `已${pkg.status === '已更正' ? '被更正' : '撤回'}，留档`
  return related.map((receipt) => `${receipt.receiptNo}：${receipt.summary}`).join('｜')
}

function receiptsOf(packageId: number) {
  return receipts.value.filter((receipt) => receipt.packageId === packageId)
}

function toggleDetail(packageId: number) {
  expanded.value = expanded.value === packageId ? null : packageId
}

function openIssue() {
  issue.value = { shiftId: '', receiver: '', routeIds: [], gearIds: [], note: '' }
  message.value = ''
  showIssue.value = true
}

function onShiftChange() {
  const shift = shifts.value.find((row) => Number(row.id) === Number(issue.value.shiftId))
  if (shift && !issue.value.receiver) issue.value.receiver = String(shift['接替人员'] ?? '')
}

function submitIssue() {
  if (!issue.value.shiftId) {
    message.value = '请选择关联班次'
    return
  }
  const result = issuePackage({
    shiftId: Number(issue.value.shiftId),
    receiver: issue.value.receiver,
    routeIds: issue.value.routeIds,
    gearIds: issue.value.gearIds,
    note: issue.value.note,
  })
  message.value = result.message
  if (result.ok) {
    showIssue.value = false
    reload()
  }
}

function openCorrect(packageId: number) {
  const pkg = packages.value.find((item) => item.id === packageId) ?? null
  correctTarget.value = pkg
  correctRouteIds.value = pkg ? pkg.routeLines.map((line) => line.refId) : []
  message.value = ''
}

function submitCorrect() {
  if (!correctTarget.value) return
  const result = issueCorrection(correctTarget.value.id, { routeIds: correctRouteIds.value })
  message.value = result.message
  if (result.ok) {
    correctTarget.value = null
    reload()
  }
}

function onWithdraw(packageId: number) {
  const result = withdrawPackage(packageId)
  message.value = result.message
  reload()
}

function onDownload(packageId: number) {
  const result = downloadPackageFile(packageId)
  message.value = result.message
}
</script>
