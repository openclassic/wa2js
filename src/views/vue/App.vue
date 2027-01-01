<script setup lang="ts">
import { useApp } from "./bridge/app";
import Controls from "./components/Controls.vue";
import SetupScreen from "./components/SetupScreen.vue";
import BootScreen from "./components/BootScreen.vue";
import GameView from "./components/GameView.vue";
import Title from "./components/Title.vue";
import SettingsPanel from "./components/Overlays.vue";
import ManualView from "./components/ManualView.vue";
import Gallery from "./components/Gallery.vue";
const { state, send, game, openOverlay, closeOverlay, exit, reload, begin, options } = useApp();
</script>
<template>
  <Controls>
    <SetupScreen v-if="state.missingManifest" @retry="send({ type: 'retryBoot' })" />
    <div v-else-if="state.bootError && !state.manifest" class="overlay">
      <div class="panel" role="alertdialog" aria-modal="true" aria-label="载入失败">
        <h2>载入失败</h2>
        <p class="dim">{{ state.bootError }}</p>
        <div class="row"><button v-focus @click="send({ type: 'retryBoot' })">重试</button></div>
      </div>
    </div>
    <BootScreen v-else-if="state.screen === 'boot' || !state.manifest" />
    <div v-else class="app">
      <Title
        v-if="state.title"
        @prepare="(scene) => send({ type: 'prepare', scene })"
        @new="send({ type: 'newGame' })"
        @chapter="begin"
        @gallery="openOverlay('gallery')"
        @extra="begin"
        @auto="send({ type: 'resumeAuto' })"
        @settings="openOverlay('settings')"
        @manual="openOverlay('manual')"
      />
      <div v-else-if="state.failed" class="overlay">
        <div class="panel">
          <h2>画面出现异常，请重新载入</h2>
          <div class="row">
            <button @click="exit">返回标题</button><button @click="reload">刷新页面</button>
          </div>
        </div>
      </div>
      <GameView
        ref="game"
        v-else-if="state.start"
        :key="state.start.playId"
        :play-id="state.start.playId"
        :manifest="state.manifest"
        :replay="state.start.replay"
        :start-scene="state.start.startScene"
        :start-idx="state.start.startBlob?.idx ?? 0"
        :start-blob="state.start.startBlob"
        :start-selection="state.start.startSelection"
        :settings="state.settings"
        @exit="exit"
        @settings="openOverlay('settings')"
      />
      <Gallery
        v-if="state.overlay === 'gallery'"
        :return-scene="state.returnScene"
        @replay="(scene) => send({ type: 'replay', scene })"
        @close="closeOverlay"
        @extra="begin"
      />
      <SettingsPanel
        :snapshot="game?.preview()"
        :dirty="state.dirty"
        :input-dirty="state.inputDirty"
        v-if="state.overlay === 'settings'"
        :settings="state.settings"
        @close="closeOverlay"
      />
      <div class="write-error" role="alert" v-if="(state.dirty || state.inputDirty) && !state.overlay">
        设置未保存 <button @click="options({ type: 'retry' })">重试</button>
      </div>
      <ManualView v-if="state.overlay === 'manual'" @close="closeOverlay" />
    </div>
  </Controls>
</template>
