<template>
  <section class="handover-panel" data-testid="shift-handover-panel">
    <h3>班次交接核对与回签</h3>
    <p class="panel-desc">
      回签按交付包当时的路线与器材快照逐条确认实际收到的内容；晚到回签里已撤回的路线只留档不生效，同一件器材不重复接收。
    </p>

    <div class="panel-block shift-select">
      <label class="create-field">
        <span>选择班次</span>
        <select v-model.number="selectedShiftId" data-testid="shift-select" required>
          <option v-for="shift in shifts" :key="String(shift.id)" :value="Number(shift.id)">
            SHIF-{{ String(shift.id).padStart(4, '0') }}（出发：{{ shift['出发人员'] }} / 接替：{{ shift['接替人员'] }}，{{ shift.status }}）
          </option>
        </select>
      </label>
    </div>

    <div class="panel-block">
      <h4>本班次交付包与回签</h4>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>交付包</th>
            <th>版本/状态</th>
            <th>路线（包内快照）</th>
            <th>随行器材</th>
            <th>回签与处理结果</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="pkg in packages" :key="pkg.id" :data-testid="`pkg-row-${pkg.id}`" :data-package-status="pkg.status">
            <td>{{ pkg.packageNo }}</td>
            <td>v{{ pkg.version }} / {{ pkg.status }}</td>
            <td>
              <span v-for="line in pkg.routeLines" :key="`r-${line.refId}`" class="chip">
                {{ line.refCode }} {{ line.title }}
              </span>
            </td>
            <td>
              <span v-for="line in pkg.gearLines" :key="`g-${line.refId}`" class="chip">
                {{ line.refCode }} {{ line.title }}
              </span>
              <span v-if="!pkg.gearLines.length" class="muted">无</span>
            </td>
            <td>
              <p v-if="receiptsByPackage[pkg.id]?.length" class="receipt-list">
                <template v-for="receipt in receiptsByPackage[pkg.id]" :key="receipt.id">
                  <span class="receipt-line" :data-testid="`receipt-${receipt.id}`">
                    {{ receipt.receiptNo }}（{{ receipt.signer }}，{{ receipt.late ? '晚到' : '按期' }}）：{{ receipt.summary }}
                  </span>
                  <span
                    v-for="result in [...receipt.routeResults, ...receipt.gearResults]"
                    :key="`${receipt.id}-${result.kind}-${result.refId}`"
                    class="disposition"
                    :data-disposition="result.disposition"
                  >
                    {{ result.refCode }} → {{ result.disposition }}<template v-if="result.signature">（签名：{{ result.signature }}）</template>
                  </span>
                </template>
              </p>
              <span v-else class="muted">尚未提交回签</span>
            </td>
            <td class="row-actions">
              <button class="link" type="button" :data-testid="`download-package-${pkg.id}`" @click="onDownload(pkg.id)">
                导出交付包
              </button>
              <button class="link" type="button" :data-testid="`open-receipt-${pkg.id}`" @click="openReceipt(pkg.id)">
                提交回签
              </button>
            </td>
          </tr>
          <tr v-if="!packages.length">
            <td colspan="6" class="empty-state">该班次暂无交付包，请到「路线交付包」页面发出</td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <div class="panel-block">
      <h4>办完班次交接前的接收依据核对</h4>
      <ul class="readiness-list" data-testid="readiness-list">
        <li v-for="check in readiness.checks" :key="check.label" :data-pass="String(check.pass)" class="readiness-item">
          <strong>{{ check.pass ? '✓' : '✗' }} {{ check.label }}</strong>
          <span>{{ check.detail }}</span>
        </li>
      </ul>
      <button
        class="btn primary"
        type="button"
        data-testid="complete-shift"
        :disabled="busy"
        @click="onComplete"
      >
        办完班次交接
      </button>
    </div>

    <div v-if="receiptTarget" class="modal-backdrop" data-testid="receipt-modal">
      <form class="modal" @submit.prevent="onSubmitReceipt">
        <h3>提交回签 · {{ receiptTarget.packageNo }} v{{ receiptTarget.version }}</h3>
        <p class="panel-desc">
          包当前状态「{{ receiptTarget.status }}」，提交时会按包内快照与路线/器材当前状态逐条给出处理去向。
        </p>
        <label class="create-field">
          <span>接替人实物签名</span>
          <input v-model="signer" data-testid="receipt-signer" required placeholder="接替人姓名" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="receiptTarget = null">取消</button>
          <button class="btn primary" data-testid="submit-receipt" type="submit" :disabled="busy">
            确认提交回签
          </button>        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import {
  completeShift,
  downloadPackageFile,
  packagesOfShift,
  receiptsOfShift,
  shiftReadiness,
  submitReceipt,
} from '@/api/handover-service'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type { DeliveryPackage } from '@/domain/handover-types'

const props = defineProps<{ nonce: number }>()
const emit = defineEmits<{ (event: 'changed', message: string): void }>()

const shifts = ref<EntryRow[]>([])
const selectedShiftId = ref<number | null>(null)
const packages = ref<DeliveryPackage[]>([])
const receipts = ref<ReturnType<typeof receiptsOfShift>>([])
const readiness = ref<ReturnType<typeof shiftReadiness>>({ shiftId: 0, ready: false, checks: [] })
const receiptTarget = ref<DeliveryPackage | null>(null)
const signer = ref('')
const busy = ref(false)

const receiptsByPackage = computed(() => {
  const map: Record<number, ReturnType<typeof receiptsOfShift>> = {}
  for (const receipt of receipts.value) {
    ;(map[receipt.packageId] ??= []).push(receipt)
  }
  return map
})

function reload() {
  shifts.value = listRows('shift')
  if (selectedShiftId.value === null && shifts.value.length) {
    selectedShiftId.value = Number(shifts.value[0].id)
  }
  if (selectedShiftId.value === null) {
    packages.value = []
    receipts.value = []
    readiness.value = { shiftId: 0, ready: false, checks: [] }
    return
  }
  packages.value = packagesOfShift(selectedShiftId.value)
  receipts.value = receiptsOfShift(selectedShiftId.value)
  readiness.value = shiftReadiness(selectedShiftId.value)
}

watch(() => [selectedShiftId.value, props.nonce], reload, { immediate: true })

function openReceipt(packageId: number) {
  const pkg = packages.value.find((item) => item.id === packageId) ?? null
  receiptTarget.value = pkg
  signer.value = pkg?.receiver ?? ''
}

async function onSubmitReceipt() {
  if (!receiptTarget.value) return
  busy.value = true
  try {
    const result = submitReceipt(receiptTarget.value.id, signer.value)
    if (!result.ok) {
      emit('changed', result.message)
      return
    }
    receiptTarget.value = null
    reload()
    emit('changed', result.message)
  } finally {
    busy.value = false
  }
}

function onDownload(packageId: number) {
  const result = downloadPackageFile(packageId)
  emit('changed', result.ok ? result.message : `导出失败：${result.message}`)
}

async function onComplete() {
  if (selectedShiftId.value === null) return
  busy.value = true
  try {
    const result = completeShift(selectedShiftId.value)
    emit('changed', result.message)
    if (result.ok) reload()
  } finally {
    busy.value = false
  }
}
</script>
