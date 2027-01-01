<script setup lang="ts">
import { ref, computed, nextTick } from "vue";
import { vModal } from "../bridge/modal";
import { useRoot } from "../bridge/app";
import { tabs, performers, type Settings } from "../bridge/panels";
import ReadingPreview from "./ReadingPreview.vue";
import ControlsButton from "./ControlsButton.vue";
import SettingRange from "./SettingRange.vue";
import InputSettings from "./InputSettings.vue";

const percent = (n: number) => n + "%";
const volume = (n: number) => percent(Math.round(n * 100));

const props = defineProps<{
  dirty: boolean;
  inputDirty: boolean;
  snapshot?: {
    canvas?: HTMLCanvasElement | null;
    frame?: HTMLElement | null;
    novel: boolean;
    scroll: number;
  };
  settings: Settings;
  onClose: () => void;
}>();

const { state, options } = useRoot();
const tab = computed({ get: () => state.value.tab, set: (index: number) => options({ type: "tab", index }) });
const detail = ref(false),
  reset = ref(false),
  full = ref(false),
  novel = ref(props.snapshot?.novel ?? false);
function restore() {
  options({ type: "reset", detail: detail.value });
  reset.value = false;
}
function close() {
  if (detail.value) {
    detail.value = false;
    nextTick(() => document.getElementById("mix")?.focus());
  } else props.onClose();
}
const s = computed(() => props.settings);
const set = (patch: Partial<Settings>) => options({ type: "change", patch });
const sampleSe = () => options({ type: "sample", kind: "se" });
const sampleVoice = () => options({ type: "sample", kind: "voice" });
function changeVoice(id: (typeof performers)[number][0], e: Event) {
  const level = (e.target as HTMLInputElement).valueAsNumber;
  const voiceMix = { ...props.settings.voiceMix };
  if (level === 1) delete voiceMix[id];
  else voiceMix[id] = level;
  set({ voiceMix });
}
</script>
<template>
  <dialog v-modal class="overlay options" aria-label="系统设置" @cancel.prevent="close" @click.self="close">
    <div class="panel settings-panel">
      <header>
        <h2>系统设置</h2>
        <button class="close" @click="close">{{ detail ? "返回" : "关闭" }}</button>
      </header>
      <nav v-if="!detail" data-pad-tabs role="tablist" aria-label="设置分类">
        <button
          v-for="(name, i) in tabs"
          :key="name"
          role="tab"
          :id="'tab-' + i"
          :aria-controls="'page-' + i"
          :tabindex="tab === i ? 0 : -1"
          :aria-selected="tab === i"
          @click="tab = i"
        >
          {{ name }}
        </button>
      </nav>
      <div class="settings-scroll" :key="tab + String(detail)">
        <section
          v-for="(name, i) in tabs"
          :key="i"
          role="tabpanel"
          :aria-labelledby="'tab-' + i"
          :id="'page-' + i"
          :hidden="tab !== i"
        >
          <template v-if="i === tab">
            <div v-if="i === 0" class="appearance">
              <div class="sample">
                <div>{{ novel ? "NVL" : "ADV" }} · 缩放预览</div>
                <ReadingPreview :settings="s" :snapshot="snapshot" :novel="novel" />
                <button v-if="!snapshot" @click="novel = !novel">{{ novel ? "ADV" : "NVL" }} 示例</button>
                <button @click="full = true">原尺寸查看</button>
              </div>
              <div>
                <label v-if="state.manifest?.locales?.zh && state.manifest.locales.ja" class="slider">
                  语言 / Language
                  <select
                    :value="s.locale ?? state.manifest.lang ?? 'zh'"
                    @change="
                      set({ locale: ($event.target as HTMLSelectElement).value === 'ja' ? 'ja' : 'zh' })
                    "
                  >
                    <option value="zh">简体中文</option>
                    <option value="ja">日本語</option>
                  </select>
                </label>
                <SettingRange
                  :value="s"
                  :set="set"
                  setting="textSize"
                  id="reading-size"
                  label="阅读字号"
                  :bounds="[90, 150, 5]"
                  :show="percent"
                />
                <div class="slider" role="group" aria-label="阅读字体">
                  <span>字体</span>
                  <div class="tabs">
                    <button :aria-pressed="s.fontFamily === 'sans'" @click="set({ fontFamily: 'sans' })">
                      默认圆体
                    </button>
                    <button :aria-pressed="s.fontFamily === 'serif'" @click="set({ fontFamily: 'serif' })">
                      宋体
                    </button>
                  </div>
                </div>
                <SettingRange
                  :value="s"
                  :set="set"
                  setting="lineSpacing"
                  label="正文行距"
                  :bounds="[90, 150, 5]"
                  :show="percent"
                />
                <SettingRange
                  :value="s"
                  :set="set"
                  setting="dialogOpacity"
                  label="不透明度"
                  :bounds="[40, 100, 5]"
                  :show="percent"
                />

                <button @click="set({ dialogOpacity: 100 })">最大对比度</button>
                <p v-if="s.dialogOpacity < 75">明亮画面可能降低文字对比度。</p>
              </div>
            </div>
            <div v-else-if="i === 1">
              <h3>播放</h3>
              <SettingRange
                :value="s"
                :set="set"
                setting="textSpeed"
                label="文字速度"
                :bounds="[4, 48, 2]"
                :show="(n) => n + ' 字/秒'"
              />
              <SettingRange
                :value="s"
                :set="set"
                setting="autoDelay"
                label="自动间隔"
                :bounds="[400, 3000, 100]"
                :show="(n) => n / 1000 + ' 秒'"
              />
              <div class="slider">
                <label for="timed-dialogue">跟随演出节奏</label>
                <input
                  type="checkbox"
                  id="timed-dialogue"
                  :checked="s.timedDialogue"
                  @change="set({ timedDialogue: ($event.target as HTMLInputElement).checked })"
                /> <span>{{ s.timedDialogue ? "开" : "关" }}</span>
              </div>

              <div class="slider">
                <label for="skip-unread">允许跳过未读剧情</label>
                <input
                  type="checkbox"
                  id="skip-unread"
                  :checked="s.skipUnread"
                  @change="set({ skipUnread: ($event.target as HTMLInputElement).checked })"
                /> <span>{{ s.skipUnread ? "开" : "关" }}</span>
              </div>

              <p>开启后，跳过会略过尚未阅读的剧情。</p>
            </div>
            <template v-else-if="i === 2">
              <div v-if="!detail">
                <h3>声音</h3>
                <p v-if="!state.audioSupported" role="status" class="dim">
                  当前浏览器不支持 Web Audio，剧情语音、音乐与音效不可用。
                </p>
                <SettingRange
                  :value="s"
                  :set="set"
                  setting="bgm"
                  label="BGM"
                  :bounds="[0, 1, 0.05]"
                  :show="volume"
                />
                <SettingRange
                  :value="s"
                  :set="set"
                  setting="voice"
                  label="语音"
                  :bounds="[0, 1, 0.05]"
                  :show="volume"
                />
                <SettingRange
                  :value="s"
                  :set="set"
                  setting="se"
                  label="音效"
                  :bounds="[0, 1, 0.05]"
                  :show="volume"
                />

                <div class="row">
                  <button :disabled="!state.audioSupported" @click="sampleSe">试听音效</button>
                  <button :disabled="!state.audioSupported" @click="sampleVoice">试听语音</button>
                </div>

                <button id="mix" @click="detail = true">分角色音量</button>
              </div>
              <div v-else>
                <h3>分角色音量</h3>
                <div v-for="[id, name] in performers" :key="id" class="slider">
                  <label :for="'voice-role-' + id">{{ name }}</label>
                  <input
                    type="range"
                    :style="{ '--fill': volume(s.voiceMix[id] ?? 1) }"
                    :id="'voice-role-' + id"
                    min="0"
                    max="1"
                    step=".05"
                    :value="s.voiceMix[id] ?? 1"
                    :aria-valuetext="volume(s.voiceMix[id] ?? 1)"
                    @input="changeVoice(id, $event)"
                  />
                  <output :for="'voice-role-' + id">{{ volume(s.voiceMix[id] ?? 1) }}</output>
                </div>
              </div></template
            >
            <InputSettings v-else />
          </template>
        </section>
      </div>
      <footer>
        <ControlsButton v-if="tab === 3" />
        <div v-if="dirty || inputDirty" role="alert">
          仅本次生效，未能保存设置。<button @click="options({ type: 'retry' })">重试</button>
        </div>
        <button @click="reset = true">{{ detail ? "重置角色音量" : "恢复本页默认" }}</button>
      </footer>
    </div>
    <dialog v-if="reset" v-modal class="panel sheet" aria-label="恢复默认" @cancel.prevent="reset = false">
      <p>恢复{{ detail ? "分角色音量" : tabs[tab] }}默认设置？</p>
      <button autofocus @click="reset = false">取消</button><button @click="restore">确认恢复</button>
    </dialog>
    <dialog
      v-if="full"
      v-modal
      class="overlay full-preview"
      aria-label="原尺寸查看"
      @cancel.prevent="full = false"
    >
      <ReadingPreview :settings="s" :snapshot="snapshot" :novel="novel" full />
      <button @click="full = false">关闭预览</button>
    </dialog>
  </dialog>
</template>
