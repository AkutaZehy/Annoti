<script setup lang="ts">
// 主布局：菜单顶栏 + （文档视图 | 拖拽条 | 侧栏[批注/大纲]）+ 全局快捷键 + toast。
// 2.1：侧栏加大纲页签；拖拽文件打开；全局快捷键（Ctrl+O/F/G/±/0，Esc）。

import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import TopBar from "./TopBar.vue";
import DocumentViewer from "./DocumentViewer.vue";
import AnnotationList from "./AnnotationList.vue";
import OutlinePanel from "./OutlinePanel.vue";
import Icon from "./ui/Icon.vue";
import { useDocument } from "@/composables/useDocument";
import { useSettings } from "@/composables/useSettings";
import { useAnnotations } from "@/composables/useAnnotations";
import { useToastStore } from "@/stores/toastStore";
import { cardCount } from "@/core/threads";
import { regionMode, setRegionMode, toggleRegionMode, sidebarVisible } from "@/composables/useViewTools";
import { getPlatform } from "@/platform";

const appVersion = __APP_VERSION__;

const { currentDoc, adopt, openFile, restoreLast } = useDocument();
const { settings, init } = useSettings();
const { annotations } = useAnnotations();

const viewerRef = ref<InstanceType<typeof DocumentViewer> | null>(null);

let unlistenDrop: (() => void) | null = null;

// ---- 全局拖拽视觉反馈：拖文件悬停时全屏遮罩，松开即打开 ----
// Wails v3 由窗口事件处理外部文件拖放，并给 data-file-drop-target（body）
// 加 file-drop-target-active 类；这里保留 dragDepth 供纯浏览器 mock 使用，
// v3 壳内即使 DOM drag 事件不触发，也由该全局类显示遮罩。
const dragDepth = ref(0);

function onDragEnter(e: DragEvent) {
  if (!e.dataTransfer?.types.includes("Files")) return;
  dragDepth.value++;
}

function onDragLeave() {
  if (dragDepth.value > 0) dragDepth.value--;
}

function onDragOver(e: DragEvent) {
  // 外部文件拖入由 Wails v3 接管，DOM 侧不做 preventDefault
  if (e.dataTransfer?.types.includes("Files")) return;
}

function onDropDismiss() {
  dragDepth.value = 0; // 平台层回调负责打开文档，这里只收遮罩
}

onMounted(async () => {
  await init();
  await restoreLast();
  // 拖拽文件到窗口打开（仅 Wails 壳提供；mock 用浏览器 HTML5 drop）
  unlistenDrop =
    getPlatform().onDroppedDocument?.((doc) => {
      dragDepth.value = 0;
      void adopt(doc).then(() => showToast(`已打开 ${doc.name}`));
    }) ?? null;
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  unlistenDrop?.();
  window.removeEventListener("keydown", onKeydown);
});

// ---- 全局快捷键 ----
// Ctrl 组合在任何焦点下生效；Esc 仅在非输入焦点时用于退出框选
// （查找条自处理自己的 Esc）。

function isTypingTarget(t: EventTarget | null): boolean {
  return (t as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]") != null;
}

function onKeydown(e: KeyboardEvent) {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === "o") {
    e.preventDefault();
    void openFile();
    return;
  }
  if (!currentDoc.value) return;
  if (ctrl && e.key.toLowerCase() === "f") {
    e.preventDefault();
    viewerRef.value?.openFind();
  } else if (ctrl && e.key.toLowerCase() === "g") {
    e.preventDefault();
    toggleRegionMode();
  } else if (ctrl && (e.key === "=" || e.key === "+")) {
    e.preventDefault();
    viewerRef.value?.zoom(0.1);
  } else if (ctrl && e.key === "-") {
    e.preventDefault();
    viewerRef.value?.zoom(-0.1);
  } else if (ctrl && e.key === "0") {
    e.preventDefault();
    viewerRef.value?.zoomReset();
  } else if (e.key === "Escape" && !isTypingTarget(e.target) && regionMode.value) {
    setRegionMode(false);
  }
}

// ---- 侧栏（批注 / 大纲 页签） ----
// sidebarVisible 在 useViewTools（视图菜单勾选共享）

const sideTab = ref<"notes" | "outline">("notes");
const outlineItems = computed(() => viewerRef.value?.outline ?? []);
/** 与列表头同一口径的卡片数（见 core/threads.cardCount） */
const annoCardCount = computed(() => cardCount(annotations.value));

function onLocate(id: string) {
  viewerRef.value?.locate(id);
}

function onOutlineLocate(item: { key: string; level: number; label: string }) {
  viewerRef.value?.locateOutline(item);
}

const mainStyle = computed(() => ({
  "--sidebar-width": `${settings.value.sidebarWidth}%`,
}));

// ---- 侧栏宽度拖拽 ----

const dragging = ref(false);
let startX = 0;
let startWidth = 0;

function startResize(e: MouseEvent) {
  dragging.value = true;
  startX = e.clientX;
  startWidth = settings.value.sidebarWidth;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  document.addEventListener("mousemove", onResize);
  document.addEventListener("mouseup", stopResize);
}

function onResize(e: MouseEvent) {
  if (!dragging.value) return;
  const wrapper = document.querySelector(".main-area") as HTMLElement | null;
  if (!wrapper) return;
  const delta = ((startX - e.clientX) / wrapper.getBoundingClientRect().width) * 100;
  settings.value.sidebarWidth = Math.round(
    Math.max(16, Math.min(55, startWidth + delta)) * 10,
  ) / 10;
}

function stopResize() {
  dragging.value = false;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
  document.removeEventListener("mousemove", onResize);
  document.removeEventListener("mouseup", stopResize);
}

// ---- toast 与帮助弹窗 ----

const toastStore = useToastStore();

function showToast(message: string) {
  toastStore.show(message);
}

const showModal = ref<"none" | "about" | "shortcuts">("none");

const SHORTCUTS: [string, string][] = [
  ["Ctrl+O", "打开文档"],
  ["Ctrl+F", "在文档中查找（Enter / Shift+Enter 跳转）"],
  ["Ctrl+G", "框选批注模式（图片 / 文本块）"],
  ["Ctrl+滚轮", "缩放文档字号"],
  ["Ctrl+= / Ctrl+- / Ctrl+0", "放大 / 缩小 / 重置缩放"],
  ["Esc", "退出框选 / 关闭查找"],
];
</script>

<template>
  <div
    class="layout"
    @dragenter="onDragEnter"
    @dragleave="onDragLeave"
    @dragover="onDragOver"
    @drop="onDropDismiss"
  >
    <TopBar
      @toast="showToast"
      @find="viewerRef?.openFind()"
      @about="showModal = 'about'"
      @shortcuts="showModal = 'shortcuts'"
    />

    <main class="main-area" :style="mainStyle">
      <section class="viewer-pane">
        <DocumentViewer
          v-if="currentDoc"
          ref="viewerRef"
          :content="currentDoc.content"
          :mode="currentDoc.mode"
        />
        <div v-else class="welcome">
          <div class="welcome-card">
            <!-- 风格派品牌面点缀：粗线分格、只横竖、红黄蓝平涂、大片留白、不对称平衡；
                 网格线取主题墨色（非纯黑），让构图长在稿纸上。色值来源：设计风格小课·风格派（作者自选 hex）。 -->
            <svg
              class="de-stijl-plate"
              viewBox="0 0 440 280"
              aria-hidden="true"
              focusable="false"
            >
              <rect class="ds-anim ds-x ds-red" x="0" y="0" width="170" height="88" />
              <rect class="ds-anim ds-x ds-yellow" x="380" y="0" width="60" height="88" />
              <rect class="ds-anim ds-y ds-blue" x="300" y="88" width="140" height="192" />
              <rect class="ds-anim ds-x ds-line" x="0" y="85" width="440" height="6" />
              <rect class="ds-anim ds-x ds-line" x="0" y="177" width="300" height="6" />
              <rect class="ds-anim ds-y ds-line" x="167" y="0" width="6" height="91" />
              <rect class="ds-anim ds-y ds-line" x="297" y="85" width="6" height="195" />
              <rect class="ds-anim ds-y ds-line" x="377" y="0" width="6" height="91" />
              <rect class="ds-anim ds-x ds-line" x="0" y="0" width="440" height="6" />
              <rect class="ds-anim ds-x ds-line" x="0" y="274" width="440" height="6" />
              <rect class="ds-anim ds-y ds-line" x="0" y="0" width="6" height="280" />
              <rect class="ds-anim ds-y ds-line" x="434" y="0" width="6" height="280" />
            </svg>
            <h1>Read &amp; Note</h1>
            <p>打开 Markdown、纯文本、HTML、JSON、XML、CSV 或 EPUB 文档，像在稿纸上一样划线、框选、批注、讨论。</p>
            <button class="open-btn" @click="openFile">
              <Icon name="folder-open" :size="15" /> 打开文档
            </button>
            <small class="drop-hint">
              <Icon name="folder-open" :size="13" />
              也可以把文件直接拖进窗口任意位置
            </small>
            <small>批注数据保存在本地 SQLite 数据库，可通过 .annoti.json 与他人交换、离线合并讨论串</small>
          </div>
        </div>
      </section>

      <div v-if="currentDoc && sidebarVisible" class="resize-handle" @mousedown="startResize"></div>

      <aside v-if="currentDoc && sidebarVisible" class="sidebar">
        <div class="side-tabs">
          <button :class="{ on: sideTab === 'notes' }" @click="sideTab = 'notes'">
            批注<em v-if="annoCardCount">{{ annoCardCount }}</em>
          </button>
          <button :class="{ on: sideTab === 'outline' }" @click="sideTab = 'outline'">大纲</button>
        </div>
        <AnnotationList v-show="sideTab === 'notes'" @locate="onLocate" />
        <OutlinePanel v-show="sideTab === 'outline'" :items="outlineItems" @locate="onOutlineLocate" />
      </aside>

      <button
        v-if="currentDoc"
        class="sidebar-toggle"
        :title="sidebarVisible ? '隐藏侧栏' : '显示侧栏'"
        @click="sidebarVisible = !sidebarVisible"
      >
        {{ sidebarVisible ? "»" : "«" }}
      </button>
    </main>

    <!-- 帮助弹窗 -->
    <Transition name="fade">
      <div v-if="showModal !== 'none'" class="modal-mask" @click.self="showModal = 'none'">
        <div class="modal">
          <template v-if="showModal === 'about'">
            <h2>Annoti</h2>
            <p class="ver">{{ appVersion }}</p>
            <p>本地文档批注工具——划线、便签、讨论串、区域批注。<br />Markdown / 文本 / HTML / JSON / XML / CSV / EPUB</p>
          </template>
          <template v-else>
            <h2>快捷键</h2>
            <table class="keys">
              <tbody>
                <tr v-for="[k, v] in SHORTCUTS" :key="k">
                  <td><kbd>{{ k }}</kbd></td>
                  <td>{{ v }}</td>
                </tr>
              </tbody>
            </table>
          </template>
          <button class="close" @click="showModal = 'none'">关闭</button>
        </div>
      </div>
    </Transition>

    <!-- 拖拽文件悬停时的全屏提示遮罩（drop 由平台层处理，这里只做视觉）。
         始终挂在 DOM，用可见性切换显隐：不用 Transition，快速连续拖入时
         enter/leave 互撞会让 transitionend 永不触发、遮罩卡死（实测踩坑）；
         Wails v3 给 body 加 file-drop-target-active 时同样显示。 -->
    <div class="drop-overlay" :class="{ 'is-visible': dragDepth > 0 }">
      <div class="drop-frame" aria-hidden="true">
        <i class="frame-tab frame-tab-red"></i>
        <i class="frame-tab frame-tab-blue"></i>
      </div>
      <div class="drop-card">
        <p>松开以打开文档</p>
        <i class="drop-mark" aria-hidden="true"></i>
        <small>支持 Markdown / 文本 / HTML / JSON / XML / CSV / EPUB</small>
      </div>
    </div>

    <Transition name="toast">
      <div v-if="toastStore.message" class="toast">{{ toastStore.message }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.layout {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
}

.main-area {
  flex: 1;
  display: flex;
  min-height: 0;
  position: relative;
}

.viewer-pane {
  flex: 1;
  min-width: 0;
  position: relative;
}

.sidebar {
  width: var(--sidebar-width, 30%);
  min-width: 220px;
  background: var(--sidebar-bg, #f5f5f5);
  border-left: 1px solid var(--sidebar-border, #ddd);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.side-tabs {
  display: flex;
  gap: 2px;
  padding: 8px 10px 0;
  border-bottom: 1px solid var(--sidebar-border, #e2ded2);
  flex-shrink: 0;
}

.side-tabs button {
  border: none;
  background: transparent;
  font-size: 13px;
  padding: 7px 14px;
  cursor: pointer;
  color: var(--text-secondary, #6f6a5e);
  border-radius: 8px 8px 0 0;
  border-bottom: 2px solid transparent;
}

.side-tabs button.on {
  color: var(--text-primary, #37352f);
  font-weight: 600;
  border-bottom-color: var(--accent, #b45309);
}

.side-tabs em {
  font-style: normal;
  margin-left: 5px;
  font-size: 11px;
  color: var(--text-tertiary, #a39d8d);
}

.side-tabs + * {
  flex: 1;
  min-height: 0;
}

.resize-handle {
  width: 5px;
  cursor: col-resize;
  flex-shrink: 0;
  background: transparent;
  transition: background 0.15s;
}

.resize-handle:hover {
  background: var(--accent, #b45309);
}

.sidebar-toggle {
  position: absolute;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  z-index: 50;
  width: 18px;
  height: 56px;
  border: 1px solid var(--border, #ddd);
  border-right: none;
  border-radius: 8px 0 0 8px;
  background: var(--bg-secondary, #f5f5f5);
  color: var(--text-secondary, #666);
  cursor: pointer;
  font-size: 12px;
}

.sidebar-toggle:hover {
  color: var(--accent, #b45309);
}

.welcome {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--doc-bg, #fff);
}

.welcome-card {
  text-align: center;
  max-width: 420px;
  padding: 40px;
  color: var(--text-secondary, #666);
}

.welcome-card h1 {
  font-family: var(--font-serif, Georgia, serif);
  color: var(--text-primary, #37352f);
  margin-bottom: 8px;
  font-size: 2rem;
}

/* 风格派构图：色块平涂，网格线取主题墨色；入场动效只走横竖（刷满），无弹跳。 */
.de-stijl-plate {
  display: block;
  width: min(340px, 100%);
  margin: 0 auto 30px;
}

.ds-red {
  fill: #d0302a;
}

.ds-yellow {
  fill: #ebc226;
}

.ds-blue {
  fill: #1d3f8c;
}

.ds-line {
  fill: var(--text-primary, #37352f);
}

.dark-theme .ds-blue {
  fill: #2c4fae; /* 暗底上原蓝 #1d3f8c 过闷，微提亮，色相不变 */
}

.ds-anim {
  transform-box: fill-box;
  animation: 0.42s cubic-bezier(0.25, 0, 0.3, 1) both;
}

.ds-x {
  transform-origin: left center;
  animation-name: ds-brush-x;
}

.ds-y {
  transform-origin: center top;
  animation-name: ds-brush-y;
}

.ds-line {
  animation-duration: 0.26s;
}

.ds-red {
  animation-delay: 0.2s;
}

.ds-yellow {
  animation-delay: 0.34s;
}

.ds-blue {
  animation-delay: 0.46s;
}

@keyframes ds-brush-x {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}

@keyframes ds-brush-y {
  from {
    transform: scaleY(0);
  }
  to {
    transform: scaleY(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ds-anim {
    animation: none;
  }
}

.open-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 20px 0 12px;
  padding: 9px 26px;
  font-size: 14.5px;
  border: none;
  border-radius: 8px;
  background: var(--btn-primary-bg, #37352f);
  color: var(--btn-primary-text, #faf9f5);
  font-weight: 600;
  cursor: pointer;
}

.open-btn:hover {
  opacity: 0.88;
}

.welcome-card small {
  display: block;
  color: var(--text-tertiary, #999);
}

.drop-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  padding: 5px 12px;
  border: 1px dashed var(--border, #e2ded2);
  border-radius: 999px;
  color: var(--text-secondary, #6f6a5e);
}

/* 拖拽悬停全屏遮罩：风格派平涂——不透明底、粗实线框、无圆角无阴影，
   强反馈靠平涂与粗框而非柔影；显隐仍即时（见上方模板注释的踩坑记录）。 */
.drop-overlay {
  position: fixed;
  inset: 0;
  z-index: 450;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-primary, #faf9f5);
  pointer-events: none; /* 不拦截 drop，事件穿透到平台层 */
  visibility: hidden;
  opacity: 0;
}

.drop-overlay.is-visible,
:global(body.file-drop-target-active) .drop-overlay {
  visibility: visible;
  opacity: 1;
}

/* 内缩粗框：横竖直角；两个原色块骑在框线上，位置不对称。 */
.drop-frame {
  position: absolute;
  inset: 14px;
  border: 3px solid var(--text-primary, #37352f);
}

.frame-tab {
  position: absolute;
  width: 48px;
  height: 12px;
}

.frame-tab-red {
  top: -7px;
  left: 12%;
  background: #d0302a;
}

.frame-tab-blue {
  bottom: -7px;
  right: 12%;
  background: #1d3f8c;
}

.dark-theme .frame-tab-blue {
  background: #2c4fae; /* 同 .ds-blue：暗底微提亮 */
}

.drop-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 34px 54px;
  border: 3px solid var(--text-primary, #37352f);
  background: var(--bg-primary, #faf9f5);
}

.drop-card p {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: var(--text-primary, #37352f);
}

.drop-mark {
  width: 64px;
  height: 12px;
  background: #ebc226;
}

.drop-card small {
  color: var(--text-tertiary, #a39d8d);
}

/* ---- 帮助弹窗 ---- */

.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(30, 26, 18, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 400;
}

.modal {
  background: var(--bg-primary, #faf9f5);
  border: 1px solid var(--border, #e2ded2);
  border-radius: 14px;
  padding: 26px 30px;
  min-width: 340px;
  max-width: 460px;
  color: var(--text-primary, #37352f);
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.25);
}

.modal h2 {
  font-family: var(--font-serif, Georgia, serif);
  margin: 0 0 4px;
}

.ver {
  color: var(--accent, #b45309);
  font-size: 13px;
  margin: 0 0 10px;
  font-variant-numeric: tabular-nums;
}

.modal p {
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-secondary, #6f6a5e);
}

.keys {
  border-collapse: collapse;
  margin-top: 6px;
}

.keys td {
  padding: 6px 14px 6px 0;
  font-size: 13px;
  color: var(--text-secondary, #6f6a5e);
}

kbd {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11.5px;
  background: var(--bg-tertiary, #e8e5da);
  border: 1px solid var(--border-light, #edeae0);
  border-radius: 4px;
  padding: 1px 6px;
  white-space: nowrap;
}

.close {
  margin-top: 16px;
  border: 1px solid var(--border, #e2ded2);
  background: transparent;
  color: var(--text-primary, #37352f);
  border-radius: 6px;
  padding: 6px 18px;
  font-size: 13px;
  cursor: pointer;
}

.close:hover {
  background: var(--bg-tertiary, #e8e5da);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--bg-secondary, #2a2a2a);
  color: var(--text-primary, #eee);
  border: 1px solid var(--border, #444);
  border-radius: 8px;
  padding: 10px 18px;
  font-size: 13px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
  z-index: 500;
  max-width: 70vw;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px);
}
</style>
