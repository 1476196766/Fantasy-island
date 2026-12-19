<script setup>
import { computed, ref } from 'vue'
import { TOOL_LEVELS } from '../game/config.js'
import { FURNITURE, upgradeQuote } from '../game/market.js'

const props = defineProps({ state:Object, shelf:String, pending:Boolean, shared:Boolean })
const emit = defineEmits(['buy','close'])
const section = ref(props.shelf || 'gear')
const gear = computed(() => section.value === 'gear')
const catalog = computed(() => gear.value ? TOOL_LEVELS.slice(1).map(t => ({
  ...t, id:t.level, category:`Lv.${t.level}`, price:t.cost
})) : FURNITURE)
const owns = id => gear.value ? id <= props.state.toolLevel : props.state.furniture.includes(id)
const first = () => (catalog.value.find(p => !owns(p.id)) || catalog.value[0]).id
const pick = ref(first())
function switchTo(value) { section.value = value; pick.value = first() }
const item = computed(() => catalog.value.find(p => p.id === pick.value))
const quote = computed(() => gear.value && upgradeQuote(props.state.toolLevel,pick.value))
const cost = computed(() => quote.value?.cost ?? item.value.price)
const label = computed(() => {
  if (props.pending) return '等待房主结算…'
  if (owns(pick.value)) return gear.value ? '已解锁' : '已送到家中'
  if (props.shelf !== section.value) return '到对应货架旁购买'
  if (props.state.gold < cost.value) return `还差 ${cost.value - props.state.gold} 金币`
  return ''
})
const art = {
  plant:'M10 21h12l-2 8h-8zM16 21V9Q5 7 5 3Q16 2 16 13Q22 4 28 7Q25 14 16 15M16 20Q8 20 5 13Q12 12 16 20',
  print:'M3 5h26v22H3zM6 22l7-9 5 6 3-3 5 6zM23 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  rug:'M4 8h24v16H4zM8 11h16v10H8zM12 16l4-3 4 3-4 3zM4 12H2m2 4H2m2 4H2m26-8h2m-2 4h2m-2 4h2',
  stool:'M8 28V5h16v23M8 10h16M6 17h20v4H6zM13 5v5m6-5v5',
  curtain:'M2 5h28M5 5v22h6L8 17Q14 12 14 5M27 5v22h-6l3-10Q18 12 18 5M5 17h4m14 0h4',
  night:'M5 9h22v16H5zM5 17h22M8 25v3m16-3v3M14 13h4m-4 8h4',
  lamp:'M10 4h12l4 10H6zM16 14v14m-7 0h14m-2-14v5',
  coffee:'M3 12h26v4H3zM6 16v9m20-9v9M6 22h20M10 12V7h7v5',
  table:'M2 10h28v4H2zM7 14 5 27m20-13 2 13M7 18h18',
  books:'M5 4h22v24H5zM5 16h22M9 8v8m4 0V7m4 2 3 7m-8 4v8m5 0v-8m5 1v7',
  desk:'M3 12h26v4H3zM6 16v11m20 0V16M16 16v6h10M8 12V6h10v6',
  wardrobe:'M6 3h20v25H6zM16 3v25m-3-14v4m6-4v4M9 28v2m14-2v2',
  sofa:'M6 15v-4q0-4 4-4h12q4 0 4 4v4M8 19h16v-3a3 3 0 0 1 6 0v8H2v-8a3 3 0 0 1 6 0zM16 7v12M6 24v3m20-3v3',
  bed:'M3 16h26v8H3zM6 16V7h20v9M6 24v3m20-3v3M9 16v-5h14v5m-7-5v5',
  1:'M4 28Q13 7 26 4v17a3 3 0 1 1-6 0M13 20a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  2:'M10 4h12v5H10zM11 9l-4 5v13h18V14l-4-5M7 15h18M7 23h18M13 19h6',
  3:'M3 29 16 7l12-4-6 20a3 3 0 1 1-6-2M4 23l5 3M15 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  4:'M3 29l10-10M29 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 9l11 11M17 4l11 11M12 15 23 4M17 20 28 9',
  5:'M4 28l9-9M28 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0M13 12l9 9M17 7l10 10M13 17 23 7M17 21l10-10M5 4v6M2 7h6'
}
</script>

<template>
  <div class="veil" @click.self="emit('close')">
    <section class="store" role="dialog" aria-modal="true" aria-label="蓝潮海上精品店">
      <header><div><small>BLUE TIDE  /  ISLAND GOODS</small><h2>蓝潮海上精品店</h2></div>
        <strong>{{ shared ? '共享' : '持有' }} {{ state.gold.toLocaleString() }} 金币</strong>
        <button aria-label="关闭商店" @click="emit('close')">×</button>
      </header>
      <nav><button v-for="(title,id) in {gear:'渔具工坊', furniture:'海岛家居'}" :key="id" :aria-pressed="section===id" @click="switchTo(id)">{{ title }}</button>
        <span>{{ shelf === section ? (gear ? '每升一级获得一枚碎片' : '本局购买，自动送到家中') : '仅查看价目 · 请靠近对应货架' }}</span>
      </nav>
      <main>
        <div class="list" :key="section">
          <button v-for="p in catalog" :key="p.id" :data-item="p.id" :aria-pressed="pick===p.id" @click="pick=p.id">
            <svg viewBox="0 0 32 32"><path :d="art[p.id]" /></svg>
            <div><small>{{ p.category }}</small><b>{{ p.name }}</b></div>
            <strong>{{ owns(p.id) ? '已拥有' : p.price.toLocaleString() + ' 金币' }}</strong>
          </button>
        </div>
        <aside aria-live="polite">
          <svg viewBox="0 0 32 32"><path :d="art[pick]" /></svg>
          <h3>{{ item.name }}</h3>
          <p v-if="gear">范围 {{ item.radius }} 米 · 每次 {{ item.maxCatch }} 条{{ item.bait ? ' · 可投饵' : '' }}</p>
          <p v-else>{{ item.category }} · {{ shared ? '两人共享同一套陈设' : '购买后自动布置到红顶别墅' }}</p>
          <p v-if="quote && quote.items.length > 1" class="bundle">含前置：{{ quote.items.slice(0,-1).map(i=>i.name).join('、') }}<br>本次共获得 {{ quote.items.length }} 枚碎片</p>
          <div class="bill"><span>{{ owns(pick) ? '已拥有' : '合计' }}</span><b v-if="!owns(pick)">{{ cost.toLocaleString() }} 金币</b></div>
          <button class="pay" :disabled="!!label" @click="emit('buy',section,pick)">{{ label || '确认购买' }}</button>
        </aside>
      </main>
    </section>
  </div>
</template>

<style scoped>
.veil{position:absolute;inset:0;z-index:39;background:#031c32a6;display:grid;place-items:center;pointer-events:auto;backdrop-filter:blur(5px)}
.store{width:min(900px,94vw);max-height:92vh;display:flex;flex-direction:column;overflow:hidden;border:2px solid #f3d095;border-radius:22px;box-shadow:0 18px 70px #00162588;color:#153c4d;background:#fff5dd;text-align:left;font:14px/1.5 'Microsoft YaHei',sans-serif}
button{font:inherit;cursor:pointer;border:0;color:inherit;background:transparent}button:focus-visible{outline:3px solid #ed973c;outline-offset:-4px}button:disabled{cursor:default}
header,nav,.list button,.bill{display:flex;align-items:center;gap:14px}header{background:#084359;color:#fff5dc;padding:17px 25px;box-shadow:inset 0 -4px #21a5a9}header small{letter-spacing:2px;font-size:10px;color:#8ddbd7}h2,h3,p{margin:0}h2{letter-spacing:2px;font-size:23px}header strong{margin-left:auto;color:#ffda8c}header button{border:1px solid #ffffff55;border-radius:50%;font-size:24px;width:34px;line-height:32px}
nav{padding:14px 24px;gap:6px}nav button{border-radius:30px;padding:6px 14px;font-weight:bold}nav button[aria-pressed=true]{background:#126673;color:white}nav span{margin-left:auto;font-size:13px;color:#655139}
main{display:grid;grid-template-columns:1fr 35%;gap:18px;padding:0 23px 22px;min-height:0;overflow:auto}.list{overflow-y:auto;scrollbar-color:#d3af78 transparent;padding-right:6px;max-height:min(51vh,460px)}.list button{width:100%;padding:8px 13px;border:1px solid #e7d6b8;border-radius:12px;background:#fffdf4;text-align:left;margin-bottom:7px;min-height:67px}.list button:last-child{margin-bottom:0}.list button:hover,.list button[aria-pressed=true]{border-color:#148181;background:#e1f4ed;box-shadow:inset 3px 0 #148181}.list b{display:block}.list strong{margin-left:auto;font-size:13px;white-space:nowrap;color:#97551d}.list small{color:#647980}
svg{width:32px;height:32px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;color:#107878;flex-shrink:0}aside{border-radius:16px;padding:19px;background:#0a4959;color:#fff6db;display:flex;flex-direction:column;align-items:center;gap:9px;text-align:center}aside svg{padding:17px;border-radius:50%;background:#ffffff10;color:#ffdb8b;width:60px;height:60px;stroke-width:1.25}h3{font-size:19px}p{font-size:13px;color:#c1ede9}.bundle{color:#ffdd9a}.bill{margin-top:auto;justify-content:space-between;align-self:stretch;padding-top:12px;border-top:1px dashed #b7eee260}.pay{background:#ffd083;color:#493018;width:100%;padding:12px 2px;border-radius:10px;font-weight:bold;font-size:16px}.pay:hover:not(:disabled){background:#ffe6a7}.pay:disabled{background:#346a77;color:#d4eae9}
@media(max-height:610px),(max-width:680px){.store{overflow:auto}header{padding:8px 12px}h2{font-size:17px}nav{padding:8px 10px;flex-wrap:wrap}nav span{font-size:11px}main{padding:0 10px 12px;gap:8px;overflow:visible;min-height:auto}.list{max-height:54vh}.list button{gap:6px;padding:6px;font-size:12px}aside{padding:10px;gap:5px}aside svg{display:none}.pay,h3{font-size:14px}}
@media(max-width:560px){main{display:flex;flex-direction:column}.list{max-height:36vh}header small{display:none}.bill{padding-top:4px}nav span{margin:0 auto}}
</style>
