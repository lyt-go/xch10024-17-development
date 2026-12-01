<template>
  <section class="handover-panel" data-testid="exportlog-audit-panel">
    <h3>交付过程追查（路线交付包与回签留痕）</h3>
    <p class="panel-desc">
      每个交付包的发出/更正和每一次回签都会自动登记一条交付记录；旧包与更正版按各自当时的路线、接收人和处理结果分别留档。
    </p>
    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th>登记编号</th>
          <th>导出范围（交付包/回签）</th>
          <th>接收人员</th>
          <th>交付时刻</th>
          <th>关联交付包</th>
          <th>关联路线（当时快照）</th>
          <th>处理结果</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="String(row.id)"
          :data-testid="`audit-row-${row.id}`"
          :data-abnormal="String(row.abnormal)"
        >
          <td>{{ row['登记编号'] }}</td>
          <td>{{ row['导出范围'] }}</td>
          <td>{{ row['接收人员'] }}</td>
          <td>{{ row['交付时刻'] }}</td>
          <td>
            <template v-if="linkOf(row.id)">
              <span class="chip">{{ linkOf(row.id)?.packageNo }} v{{ linkOf(row.id)?.version }}（{{ linkOf(row.id)?.status }}）</span>
            </template>
            <span v-else class="muted">—</span>
          </td>
          <td>
            <template v-if="linkOf(row.id)">
              <span v-for="line in linkOf(row.id)?.routeLines" :key="line.refId" class="chip">
                {{ line.refCode }} {{ line.title }}
              </span>
            </template>
            <span v-else class="muted">—</span>
          </td>
          <td>{{ row['附注'] }}</td>
        </tr>
      </tbody>
    </table></div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { listEntries } from '@/api/local-service'
import { listPackages, listReceipts } from '@/api/handover-service'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ nonce: number }>()
const rows = ref<EntryRow[]>([])
const packages = ref(listPackages())
const receipts = ref(listReceipts())

// 交付记录 → 交付包：发出/更正记录直接挂包，回签记录经回签反查包。
const linkMap = computed(() => {
  const map = new Map<number, ReturnType<typeof listPackages>[number]>()
  for (const pkg of packages.value) {
    if (pkg.exportLogId) map.set(pkg.exportLogId, pkg)
  }
  for (const receipt of receipts.value) {
    if (!receipt.exportLogId) continue
    const pkg = packages.value.find((item) => item.id === receipt.packageId)
    if (pkg) map.set(receipt.exportLogId, pkg)
  }
  return map
})

function linkOf(logId: number) {
  return linkMap.value.get(Number(logId))
}

watch(
  () => props.nonce,
  () => {
    rows.value = listEntries('exportlog').items
    packages.value = listPackages()
    receipts.value = listReceipts()
  },
  { immediate: true },
)
</script>
