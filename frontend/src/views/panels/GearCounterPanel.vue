<template>
  <section class="handover-panel" data-testid="gear-counter-panel">
    <h3>随行器材柜台 · 回签办理器材接收</h3>
    <p class="panel-desc">
      路线还没交接完也可以先凭回签接收器材：柜台开具单独的器材凭据，出发前凭凭据核对实物。
      同一件器材只接收一次，重复办理只返回原凭据。
    </p>

    <div class="panel-block">
      <h4>可办理的回签器材行</h4>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>回签</th>
            <th>交付包</th>
            <th>器材编号</th>
            <th>处理去向</th>
            <th>实物签名</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="receipt in receipts" :key="receipt.id">
            <tr v-for="result in receipt.gearResults" :key="`${receipt.id}-${result.refId}`" :data-testid="`receipt-gear-${receipt.id}-${result.refId}`">
              <td>{{ receipt.receiptNo }}</td>
              <td>{{ receipt.packageNo }} v{{ receipt.packageVersion }}</td>
              <td>{{ result.refCode }}</td>
              <td>
                <span class="disposition" :data-disposition="result.disposition">{{ result.disposition }}</span>
              </td>
              <td>{{ result.signature || '—' }}</td>
              <td class="row-actions">
                <button
                  v-if="result.disposition === '已接收'"
                  class="link"
                  type="button"
                  :data-testid="`request-voucher-${receipt.id}-${result.refId}`"
                  @click="onRequest(receipt.id, result.refId)"
                >
                  办理器材接收
                </button>
                <span v-else class="muted">重复合并项，沿用旧回签签名</span>
              </td>
            </tr>
          </template>
          <tr v-if="!receipts.length || !receipts.some((r) => r.gearResults.length)">
            <td colspan="6" class="empty-state">暂无含随行器材的回签，可先到班次交接页提交回签</td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <div class="panel-block">
      <h4>已开具的器材凭据（出发前核对实物）</h4>
      <div class="table-scroll"><table class="data-table">
        <thead>
          <tr>
            <th>凭据编号</th>
            <th>器材编号</th>
            <th>来源交付包</th>
            <th>接替人</th>
            <th>实物签名</th>
            <th>开具时刻</th>
            <th>核对状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="voucher in vouchers" :key="voucher.id" :data-testid="`voucher-row-${voucher.id}`">
            <td>{{ voucher.voucherNo }}</td>
            <td>{{ voucher.gearCode }}</td>
            <td>{{ voucher.packageNo }}</td>
            <td>{{ voucher.receiver }}</td>
            <td>{{ voucher.signature }}</td>
            <td>{{ voucher.issuedAt }}</td>
            <td>{{ voucher.status }}</td>
            <td class="row-actions">
              <button
                v-if="voucher.status === '凭据已开-待核对实物'"
                class="link"
                type="button"
                :data-testid="`verify-voucher-${voucher.id}`"
                @click="onVerify(voucher.id)"
              >
                出发前核对实物
              </button>
              <span v-else class="muted">已核对</span>
            </td>
          </tr>
          <tr v-if="!vouchers.length">
            <td colspan="8" class="empty-state">暂无器材凭据</td>
          </tr>
        </tbody>
      </table></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

import {
  listReceipts,
  listVouchers,
  requestGearVoucher,
  verifyGearVoucher,
} from '@/api/handover-service'

const props = defineProps<{ nonce: number }>()
const emit = defineEmits<{ (event: 'changed', message: string): void }>()

const receipts = ref(listReceipts())
const vouchers = ref(listVouchers())

function reload() {
  receipts.value = listReceipts()
  vouchers.value = listVouchers()
}

watch(() => props.nonce, reload, { immediate: true })

function onRequest(receiptId: number, gearId: number) {
  const result = requestGearVoucher(receiptId, gearId)
  emit('changed', result.message)
  if (result.ok) reload()
}

function onVerify(voucherId: number) {
  const result = verifyGearVoucher(voucherId)
  emit('changed', result.message)
  if (result.ok) reload()
}
</script>
