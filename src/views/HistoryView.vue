<template>
  <section class="history-view">
    <h1>Runs</h1>
    <p class="lede">
      Every finished audit is saved in this browser for {{ retentionDays }} days, then it drops off automatically.
      Nothing is sent to a server.
    </p>

    <p v-if="!entries.length" class="card empty">
      No saved runs yet. Run an audit from <router-link to="/config">Config</router-link> and it will show up here.
    </p>

    <template v-else>
      <div class="toolbar history-toolbar">
        <div class="seg" role="tablist" aria-label="History view">
          <button type="button" role="tab" :aria-selected="mode === 'calendar'" :class="{ on: mode === 'calendar' }" @click="mode = 'calendar'">Calendar</button>
          <button type="button" role="tab" :aria-selected="mode === 'list'" :class="{ on: mode === 'list' }" @click="mode = 'list'">List</button>
        </div>
        <span class="muted">{{ entries.length }} saved run{{ entries.length === 1 ? "" : "s" }}</span>
        <button class="btn secondary push" type="button" @click="clearAll">Clear all</button>
      </div>

      <div v-if="mode === 'calendar'" class="card calendar-card">
        <div class="cal-head">
          <button class="btn secondary" type="button" aria-label="Previous month" @click="shiftMonth(-1)">&lsaquo;</button>
          <h2>{{ monthLabel }}</h2>
          <button class="btn secondary" type="button" aria-label="Next month" @click="shiftMonth(1)">&rsaquo;</button>
          <button class="btn secondary" type="button" @click="goToday">Today</button>
        </div>
        <div class="cal-grid cal-dow">
          <div v-for="d in dow" :key="d">{{ d }}</div>
        </div>
        <div class="cal-grid">
          <button
            v-for="cell in cells"
            :key="cell.key"
            type="button"
            class="cal-day"
            :class="{
              other: !cell.inMonth,
              has: cell.runs.length,
              today: cell.key === todayKey,
              selected: cell.key === selectedDay
            }"
            :disabled="!cell.runs.length"
            :aria-label="cell.runs.length ? `${cell.key}: ${cell.runs.length} run(s)` : cell.key"
            @click="pickDay(cell.key)"
          >
            <span class="num">{{ cell.day }}</span>
            <span v-if="cell.runs.length" class="badge">{{ cell.runs.length }}</span>
          </button>
        </div>
      </div>

      <div class="card" v-if="mode === 'calendar'">
        <h2>{{ selectedDay ? dayTitle(selectedDay) : "Pick a day with runs" }}</h2>
        <p v-if="!selectedDay" class="muted">Days with a number have saved runs. Click one to see them.</p>
        <p v-else-if="!dayRuns.length" class="muted">No runs on this day.</p>
        <RunTable v-else :runs="dayRuns" :open-id="openId" @open="openRun" />
      </div>

      <div class="card" v-else>
        <h2>All runs</h2>
        <RunTable :runs="entries" :open-id="openId" show-date @open="openRun" />
      </div>

      <div v-if="openEntry" id="run-detail" class="card detail">
        <div class="detail-head">
          <h2>Saved results</h2>
          <button class="btn secondary" type="button" @click="removeRun(openEntry.id)">Delete this run</button>
        </div>
        <p class="lede">
          <a :href="openEntry.url" target="_blank" rel="noopener" class="url">{{ openEntry.url }}</a>
          <br />
          {{ fullDate(openEntry.savedAt) }} · {{ openEntry.crawledPages }} pages crawled · {{ openEntry.crawledUrls }} URLs fetched
        </p>

        <div class="scoreboard">
          <div v-for="m in meters(openEntry)" :key="m.id" class="score-card">
            <div class="ring" :style="{ background: `conic-gradient(${m.color} ${m.value || 0}%, #e4e8f1 0)` }">
              <div class="ring-hole">{{ m.value == null ? "—" : m.value + "%" }}</div>
            </div>
            <div class="score-label">{{ m.label }}</div>
            <div v-if="diff && diff.deltas[m.id] != null" class="delta" :class="deltaClass(diff.deltas[m.id])">
              {{ deltaText(diff.deltas[m.id]) }} vs previous
            </div>
          </div>
        </div>

        <h3>What changed</h3>
        <p v-if="!diff" class="muted">This is the first saved run for this URL, so there is nothing to compare yet.</p>
        <template v-else>
          <p class="muted">
            Compared with the previous run of this URL on {{ fullDate(diff.previous.savedAt) }}.
          </p>
          <p v-if="!diff.newlyFailed.length && !diff.fixed.length && !diff.changed.length" class="muted">
            No check changed between these two runs.
          </p>
          <div class="change-cols">
            <div v-if="diff.newlyFailed.length">
              <h4 class="bad-text">Newly failing ({{ diff.newlyFailed.length }})</h4>
              <ul class="plain">
                <li v-for="r in diff.newlyFailed" :key="r.id">{{ r.name }} <span class="muted">· {{ r.count }} URLs</span></li>
              </ul>
            </div>
            <div v-if="diff.fixed.length">
              <h4 class="ok-text">Fixed ({{ diff.fixed.length }})</h4>
              <ul class="plain">
                <li v-for="r in diff.fixed" :key="r.id">{{ r.name }}</li>
              </ul>
            </div>
            <div v-if="diff.changed.length">
              <h4>Still failing, count changed ({{ diff.changed.length }})</h4>
              <ul class="plain">
                <li v-for="r in diff.changed" :key="r.id">
                  {{ r.name }} <span class="muted">· {{ r.before }} to {{ r.count }} URLs</span>
                </li>
              </ul>
            </div>
          </div>
        </template>

        <h3>Failed checks ({{ failedChecks.length }})</h3>
        <p v-if="!failedChecks.length" class="muted">Every check passed on this run.</p>
        <details v-for="item in failedChecks" :key="item.id" class="check-acc">
          <summary>
            <span class="check-name">{{ item.name }}</span>
            <span class="pill" :class="item.priority">{{ item.priority }}</span>
            <span class="muted">{{ item.category }} · {{ item.count }} URLs</span>
          </summary>
          <ul v-if="item.rows.length" class="url-list">
            <li v-for="(row, i) in item.rows" :key="i">
              <a :href="row.url" target="_blank" rel="noopener" class="url">{{ row.url }}</a>
              <span v-if="row.cells?.length" class="muted"> — {{ row.cells.join(" · ") }}</span>
            </li>
          </ul>
          <p v-if="item.count > item.rows.length" class="muted">
            Showing the first {{ item.rows.length }} of {{ item.count }} URLs.
          </p>
        </details>
      </div>
    </template>
  </section>
</template>

<script>
import { computed, defineComponent, h, ref } from "vue";
import { scoreColor } from "../scores.js";
import {
  RETENTION_DAYS,
  clearHistory,
  compareRuns,
  dayKey,
  deleteRun,
  loadHistory,
  previousRun
} from "../history.js";

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const shortFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });

function pctCell(v) {
  return v == null ? "—" : `${v}%`;
}

const RunTable = defineComponent({
  name: "RunTable",
  props: { runs: Array, openId: String, showDate: Boolean },
  emits: ["open"],
  setup(props, { emit }) {
    return () =>
      h("div", { class: "table-wrap" }, [
        h("table", { class: "run-table" }, [
          h("thead", h("tr", [
            h("th", props.showDate ? "When" : "Time"),
            h("th", "URL"),
            h("th", "Overall"),
            h("th", "SEO"),
            h("th", "Speed"),
            h("th", "Security"),
            h("th", "Issues"),
            h("th", "Pages")
          ])),
          h("tbody", props.runs.map((r) =>
            h("tr", {
              key: r.id,
              class: ["run-row", { active: r.id === props.openId }],
              tabindex: 0,
              onClick: () => emit("open", r.id),
              onKeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); emit("open", r.id); } }
            }, [
              h("td", props.showDate ? `${shortFmt.format(r.savedAt)}, ${timeFmt.format(r.savedAt)}` : timeFmt.format(r.savedAt)),
              h("td", { class: "url" }, r.url),
              ...["overall", "seo", "speed", "security"].map((k) =>
                h("td", h("strong", { style: { color: scoreColor(r.scores[k]) } }, pctCell(r.scores[k])))
              ),
              h("td", `${r.issues} / ${r.checks}`),
              h("td", String(r.crawledPages))
            ])
          ))
        ])
      ]);
  }
});

export default {
  name: "HistoryView",
  components: { RunTable },
  setup() {
    const entries = ref(loadHistory());
    const mode = ref("calendar");
    const todayKey = dayKey(Date.now());
    const latest = entries.value[0];
    const cursor = ref(latest ? new Date(latest.savedAt) : new Date());
    const selectedDay = ref(latest ? dayKey(latest.savedAt) : "");
    const openId = ref("");

    const byDay = computed(() => {
      const map = new Map();
      for (const e of entries.value) {
        const k = dayKey(e.savedAt);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(e);
      }
      return map;
    });

    const cells = computed(() => {
      const y = cursor.value.getFullYear();
      const m = cursor.value.getMonth();
      const first = new Date(y, m, 1);
      const start = new Date(y, m, 1 - first.getDay());
      const out = [];
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const key = dayKey(d.getTime());
        out.push({ key, day: d.getDate(), inMonth: d.getMonth() === m, runs: byDay.value.get(key) || [] });
      }
      return out;
    });

    const dayRuns = computed(() => (selectedDay.value ? byDay.value.get(selectedDay.value) || [] : []));
    const openEntry = computed(() => entries.value.find((e) => e.id === openId.value) || null);
    const diff = computed(() => {
      if (!openEntry.value) return null;
      return compareRuns(openEntry.value, previousRun(openEntry.value, entries.value));
    });
    const failedChecks = computed(() => (openEntry.value?.results || []).filter((r) => !r.pass));

    function shiftMonth(n) {
      cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + n, 1);
    }
    function goToday() {
      cursor.value = new Date();
      if (byDay.value.has(todayKey)) selectedDay.value = todayKey;
    }
    function pickDay(key) {
      selectedDay.value = key;
    }
    function openRun(id) {
      openId.value = id;
      setTimeout(() => document.getElementById("run-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    }
    function refresh() {
      entries.value = loadHistory();
    }
    function removeRun(id) {
      deleteRun(id);
      openId.value = "";
      refresh();
    }
    function clearAll() {
      if (!window.confirm("Delete every saved run from this browser?")) return;
      clearHistory();
      openId.value = "";
      selectedDay.value = "";
      refresh();
    }
    function meters(e) {
      return [
        { id: "overall", label: "Overall", value: e.scores.overall },
        { id: "seo", label: "SEO", value: e.scores.seo },
        { id: "speed", label: "Speed", value: e.scores.speed },
        { id: "security", label: "Security", value: e.scores.security }
      ].map((m) => ({ ...m, color: scoreColor(m.value) }));
    }
    const deltaClass = (n) => (n > 0 ? "up" : n < 0 ? "down" : "flat");
    const deltaText = (n) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : "0") + " pts";

    return {
      entries, mode, cells, selectedDay, dayRuns, openId, openEntry, diff, failedChecks, todayKey,
      retentionDays: RETENTION_DAYS,
      dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      monthLabel: computed(() => monthFmt.format(cursor.value)),
      dayTitle: (k) => {
        const [y, m, d] = k.split("-").map(Number);
        return dayFmt.format(new Date(y, m - 1, d));
      },
      fullDate: (ms) => fullFmt.format(ms),
      shiftMonth, goToday, pickDay, openRun, removeRun, clearAll, meters, deltaClass, deltaText
    };
  }
};
</script>
