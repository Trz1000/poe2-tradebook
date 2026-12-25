<script lang="ts">
  import { onMount } from "svelte";
  import {
    loadIconCatalog,
    resolveExtensionAssetUrl,
    resolveFolderIconPath,
    type IconCatalog,
    type IconCatalogEntry
  } from "@/lib/services/item-icon-matcher";
  import { t } from "@/lib/i18n/en";
  import Button from "../common/Button.svelte";
  import SvgIcon from "../common/SvgIcon.svelte";

  interface Props {
    selected: string | null;
    onpick: (path: string | null) => void;
    onclose: () => void;
  }

  let { selected, onpick, onclose }: Props = $props();
  let catalog = $state<IconCatalog | null>(null);
  let loading = $state(true);

  onMount(() => {
    void loadIconCatalog().then((res) => {
      catalog = res;
      loading = false;
    });
  });

  const resolvedSelected = $derived(selected ? resolveFolderIconPath(selected) : null);

  const groups = $derived.by(() => {
    if (!catalog) return [];
    return [
      { key: "currencies", title: t("folder.iconGroup.currencies"), items: catalog.currencies ?? [] },
      { key: "ascendancies", title: t("folder.iconGroup.ascendancies"), items: catalog.ascendancies ?? [] },
      { key: "weapons", title: t("folder.iconGroup.weapons"), items: catalog.weapons ?? [] },
      { key: "armours", title: t("folder.iconGroup.armours"), items: catalog.armours ?? [] },
      { key: "mechanics", title: t("folder.iconGroup.mechanics"), items: catalog.mechanics ?? [] },
      { key: "tablets", title: t("folder.iconGroup.tablets"), items: catalog.tablets ?? [] },
      { key: "misc", title: t("folder.iconGroup.misc"), items: catalog.misc ?? [] }
    ].filter((g) => g.items.length > 0);
  });

  const ascendancyColumns = $derived.by(() => {
    if (!catalog?.ascendancies.length) return [];
    const byClass = new Map<string, IconCatalogEntry[]>();
    for (const entry of catalog.ascendancies) {
      const key = entry.classGroup || "Other";
      const list = byClass.get(key) ?? [];
      list.push(entry);
      byClass.set(key, list);
    }
    return Array.from(byClass.entries()).map(([className, items]) => ({ className, items }));
  });
</script>

<div class="el-icon-picker">
  <div class="el-ip-head">
    <span class="el-display">{t("folder.iconPickerTitle")}</span>
    <div class="el-ip-head-actions">
      <Button variant="ghost" size="sm" onclick={() => onpick(null)}>
        {t("folder.iconNone")}
      </Button>
      <button type="button" class="el-ip-close" aria-label={t("about.close")} onclick={onclose}>
        <SvgIcon name="x" size={13} />
      </button>
    </div>
  </div>
  {#if loading}
    <div class="el-ip-status">Loading icons...</div>
  {:else}
    <div class="el-ip-scroll el-scroll">
      {#each groups as group (group.key)}
        <div class="el-ip-group">
          <div class="el-ip-group-label">{group.title}</div>
          {#if group.key === "ascendancies" && ascendancyColumns.length > 0}
            <div class="el-ip-asc-grid">
              {#each ascendancyColumns as col (col.className)}
                <div class="el-ip-asc-col">
                  <div class="el-ip-asc-name">{col.className}</div>
                  <div class="el-ip-asc-items">
                    {#each col.items as entry (entry.id)}
                      <button
                        type="button"
                        class="el-ip-tile {resolvedSelected === entry.path || selected === entry.path ? 'is-selected' : ''}"
                        title={`${entry.label} (${col.className})`}
                        aria-label={`${entry.label} (${col.className})`}
                        onclick={() => onpick(entry.path)}
                      >
                        <img
                          src={resolveExtensionAssetUrl(entry.path)}
                          alt={entry.label}
                          loading="lazy"
                        />
                      </button>
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <div class="el-ip-grid">
              {#each group.items as entry (entry.id)}
                <button
                  type="button"
                  class="el-ip-tile {resolvedSelected === entry.path || selected === entry.path ? 'is-selected' : ''}"
                  title={entry.label}
                  aria-label={entry.label}
                  onclick={() => onpick(entry.path)}
                >
                  <img
                    src={resolveExtensionAssetUrl(entry.path)}
                    alt={entry.label}
                    loading="lazy"
                  />
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .el-icon-picker {
    border-top: 1px solid var(--el-border-gold);
    background: #0b0c0f;
    padding: 8px;
  }
  .el-ip-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
    font-size: calc(11.5px * var(--el-text-scale, 1));
    color: var(--el-gold-bright);
  }
  .el-ip-head-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .el-ip-close {
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--el-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .el-ip-close:hover {
    color: var(--el-gold-glow);
    background: var(--el-bg-hover);
  }
  .el-ip-status {
    padding: 12px;
    text-align: center;
    font-size: calc(11px * var(--el-text-scale, 1));
    color: var(--el-text-muted);
  }
  .el-ip-scroll {
    max-height: 260px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 2px;
  }
  .el-ip-group-label {
    font-size: calc(10px * var(--el-text-scale, 1));
    color: var(--el-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin-bottom: 4px;
  }
  .el-ip-asc-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 5px;
  }
  .el-ip-asc-col {
    padding: 4px;
    border-radius: 3px;
    border: 1px solid rgba(237, 231, 219, 0.06);
    background: rgba(18, 19, 24, 0.65);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .el-ip-asc-name {
    font-size: calc(9.5px * var(--el-text-scale, 1));
    color: var(--el-gold-muted);
    letter-spacing: 0.04em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .el-ip-asc-items {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .el-ip-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(28px, 1fr));
    gap: 4px;
  }
  .el-ip-tile {
    width: 28px;
    height: 28px;
    padding: 2px;
    border-radius: 3px;
    border: 1px solid var(--el-border-subtle);
    background: #121318;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: border-color 0.1s ease, background 0.1s ease;
  }
  .el-ip-tile:hover {
    border-color: var(--el-border-gold-strong);
    background: #1c1a15;
  }
  .el-ip-tile.is-selected {
    border-color: var(--el-gold-warm);
    background: rgba(212, 180, 124, 0.2);
  }
  .el-ip-tile img {
    width: 22px;
    height: 22px;
    object-fit: contain;
  }
</style>
