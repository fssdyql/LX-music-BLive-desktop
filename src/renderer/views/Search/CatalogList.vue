<template>
  <div v-if="text && view" :class="$style.catalog">
    <div v-if="view.kind !== 'search'" :class="$style.header">
      <img v-if="view.item?.img" :src="view.item.img" alt="">
      <div :class="$style.title">
        <strong :title="title">{{ title }}</strong>
        <span v-if="subtitle" :title="subtitle">{{ subtitle }}</span>
      </div>
      <base-btn v-if="view.kind === 'artist'" :disabled="view.loading" @click="albums">{{ $t('search_artist_albums') }}</base-btn>
      <base-btn v-if="view.kind === 'album'" :disabled="view.loading || !credits.length" @click="artists">{{ $t('catalog__artist') }}</base-btn>
      <div :class="$style.actions">
        <template v-if="isDetail">
          <base-btn :disabled="!ready" @click="playAll">{{ $t('list__play') }}</base-btn>
          <base-btn :disabled="!ready" @click="collect">{{ $t('list__collect') }}</base-btn>
        </template>
        <base-btn @click="back">{{ $t('back') }}</base-btn>
      </div>
    </div>
    <div :class="$style.content">
      <div v-if="message" :class="$style.message">
        <base-btn v-if="view.failed" @click="retry">{{ message }}</base-btn>
        <span v-else>{{ message }}</span>
        <base-btn v-if="!view.loading && view.page > 1" @click="go(view.page - 1)">{{ $t('back') }}</base-btn>
      </div>
      <material-online-list
        v-else-if="isDetail" :key="view.key" :list="view.data.list" :no-item="''"
        :page="view.page" :limit="view.data.limit" :total="view.data.total"
        check-api-source @play-list="play" @toggle-page="go"
      />
      <SongList v-else ref="cards" catalog :visible-source="view.source === 'all'" :list-info="view.data" @select="open" @toggle-page="go" />
    </div>
  </div>
</template>

<script>
import SongList from '@renderer/views/songList/List/components/SongList.vue'
import useCatalog from './useCatalog'

export default {
  components: { SongList },
  props: {
    type: { type: String, required: true },
    source: { type: String, required: true },
    text: { type: String, default: '' },
    page: { type: Number, default: 1 },
  },
  setup: useCatalog,
}
</script>

<style module>
.catalog { position: absolute; inset: 0; display: flex; flex-direction: column; }
.header { display: flex; padding: 8px 15px; gap: 8px; align-items: center; }
.title { flex: auto; min-width: 0; }
.title strong, .title span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.title span { margin-top: 5px; font-size: 12px; color: var(--color-font-label); }
.header img { flex: none; width: 72px; height: 72px; object-fit: cover; border-radius: 4px; }
.actions { display: flex; flex: none; }
.actions > :not(:first-child) { border-top-left-radius: 0; border-bottom-left-radius: 0; }
.actions > :not(:last-child) { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.content { position: relative; flex: auto; min-height: 0; }
.message { display: flex; height: 100%; gap: 8px; align-items: center; justify-content: center; }
</style>
