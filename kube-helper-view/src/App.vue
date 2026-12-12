<script setup lang="ts">
import { onMounted } from 'vue';
import { ThemeManager } from './utils/themeManager';
import { useRouter } from 'vue-router';
import Toast from 'primevue/toast';
import { usePushEvent } from './services/rpcClient';

const router = useRouter();

usePushEvent('themeChanged', (themeKind) => {
  ThemeManager.setTheme(themeKind);
});

onMounted(() => {
  const body = document.getElementsByTagName('body')[0];
  if (body) {
    const curpage = body.getAttribute('data-page') ?? 'sidebar';
    const curtheme = body.getAttribute('data-theme') ?? '1';
    ThemeManager.setTheme(curtheme);
    router.push({ name: curpage });
  }
});
</script>

<template>
  <Toast position="bottom-right" />
  <RouterView />
</template>

<style>

</style>
