<script setup lang="ts">
defineEmits<{ retry: [] }>();
</script>

<template>
  <main class="setup" lang="en">
    <section class="panel" aria-labelledby="setup-title">
      <strong>❄　wa2js　 /　 WHITE ALBUM 2</strong>
      <h1 id="setup-title">Bring Your Own Game</h1>
      <p>
        This player includes no game files. To play locally, use a PC copy of <i>WHITE ALBUM 2</i> you legally
        own.
      </p>
      <ol>
        <li>
          Copy the installed game folder into <code>work/source/</code>. Keep the root and IC archives
          together.
        </li>
        <li>
          Install FFmpeg. From the project directory, run <code>npm run assets:setup</code> to prepare and
          verify the game files.
        </li>
        <li>Restart <code>npm run dev</code> or rebuild before running <code>npm run preview</code>.</li>
      </ol>
      <p>Keep your installation and generated files private.</p>
      <button v-focus @click="$emit('retry')">Check again</button>
    </section>
  </main>
</template>

<style scoped>
.setup {
  display: grid;
  place-items: center;
  height: 100%;
  padding: 4vmin;
  background:
    radial-gradient(ellipse at 18% 0%, #477894, transparent 65%), linear-gradient(145deg, #173850, #061225);
}
.setup .panel {
  width: min(100%, 36rem);
  max-width: 92vw;
  min-width: 0;
  padding: clamp(1rem, 4vw, 2.5rem);
  line-height: 1.6;
  color: var(--dim);
}
strong,
code {
  color: var(--ice);
}
strong {
  font-size: 0.8rem;
  letter-spacing: 0.12em;
}
h1 {
  color: var(--ink);
  font-size: clamp(1.5rem, 5vw, 2rem);
  margin: 0.5em 0;
}
ol {
  padding-left: 1.4em;
}
li {
  padding: 0.35em 0 0.35em 0.4em;
}
button {
  color: var(--ink);
  background: var(--selected);
}
</style>
