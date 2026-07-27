# Developer Quick Reference

## Using SourceConfigPanel

### Basic Usage
```vue
<template>
  <source-config-panel />
</template>

<script>
import SourceConfigPanel from './SourceConfigPanel.vue'

export default {
  components: {
    SourceConfigPanel
  }
}
</script>
```

### No Props Required
The component is fully self-contained and uses global store:
- ✅ No prop drilling needed
- ✅ Works with reactive appSetting
- ✅ Automatically persists changes

## Accessing Settings in Other Components

### Read sourceConfig
```javascript
import { appSetting } from '@renderer/store/setting'

// Parse the JSON config
const sourceConfig = JSON.parse(appSetting['common.sourceConfig'] || '{}')

// Access specific source
const kwEnabled = sourceConfig['kw']?.enabled ?? false
const kwPriority = sourceConfig['kw']?.priority ?? 0

// Access play mode
const playMode = appSetting['common.sourcePlayMode'] // 'race' or 'quality'
```

### Update Settings
```javascript
import { updateSetting } from '@renderer/store/setting'

// Update single setting
updateSetting({ 'common.sourcePlayMode': 'quality' })

// Update entire config (remember to stringify)
const newConfig = { kw: { enabled: true, priority: 0 } }
updateSetting({ 'common.sourceConfig': JSON.stringify(newConfig) })
```

## Extending the Component

### Add New LX Source
1. Edit `SourceConfigPanel.vue` line 80-86:
```javascript
const LX_SOURCES = [
  { id: 'kw', name: 'KuwoMusic' },
  { id: 'tx', name: 'QQ Music' },
  { id: 'kg', name: 'KuGou' },
  { id: 'mg', name: 'MiGu' },
  { id: 'wy', name: 'NetEase' },
  // ADD HERE:
  { id: 'new', name: 'New Source' },
]
```

2. Add default in `defaultSetting.ts`:
```typescript
'common.sourceConfig': '{"kw":{...},"new":{"enabled":false,"priority":5}}'
```

3. Add translations in lang files

### Customize Priority Range
Edit SourceConfigPanel.vue template (line 36, 59):
```vue
<!-- Change from 1-5 to 1-10 -->
base-input(
  type="number"
  :min="1" :max="10"  <!-- HERE -->
)
```

### Add Source Status Indicator
Modify `SourceConfigPanel.vue` template to show status:
```vue
.gap-top(v-for="source in lxSources")
  base-checkbox(...)
  span(:class="$style.sourceLabel") 
    {{ source.name }}
    span(:class="$style.status") [Available]  <!-- ADD -->
```

## Common Tasks

### Check if a Source is Enabled
```javascript
const config = JSON.parse(appSetting['common.sourceConfig'] || '{}')
const isKwEnabled = config['kw']?.enabled ?? false
```

### Get All Enabled Sources in Priority Order
```javascript
const config = JSON.parse(appSetting['common.sourceConfig'] || '{}')
const enabled = Object.entries(config)
  .filter(([_, v]) => v.enabled)
  .sort((a, b) => a[1].priority - b[1].priority)
  .map(([id, _]) => id)
// Result: ['kw', 'tx', 'kg', ...]
```

### Detect if User is in Race Mode
```javascript
const isRaceMode = appSetting['common.sourcePlayMode'] === 'race'
```

### Get MF Plugin List
```javascript
import { bliveState } from '@renderer/store/blive'

bliveState.mfPlugins.forEach(plugin => {
  console.log(plugin.id, plugin.platform, plugin.version)
})
```

## Debugging Tips

### Check Current Configuration
```javascript
// In browser console:
window.lxData.appSetting['common.sourceConfig']
window.lxData.appSetting['common.sourcePlayMode']
```

### Log All Changes
```javascript
// In SourceConfigPanel.vue setup():
const saveSourceConfig = () => {
  const configJson = JSON.stringify(sourceConfig)
  console.log('Saving sourceConfig:', configJson)
  updateSetting({ 'common.sourceConfig': configJson })
}
```

### Validate JSON Format
```javascript
function validateSourceConfig(configStr) {
  try {
    const config = JSON.parse(configStr)
    for (const [id, value] of Object.entries(config)) {
      if (!value.hasOwnProperty('enabled') || !value.hasOwnProperty('priority')) {
        throw new Error(`Invalid structure for ${id}`)
      }
    }
    return { valid: true }
  } catch (e) {
    return { valid: false, error: e.message }
  }
}
```

## Testing Guide

### Unit Test Example
```javascript
import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import SourceConfigPanel from '@/components/SourceConfigPanel.vue'

describe('SourceConfigPanel', () => {
  let wrapper

  beforeEach(() => {
    wrapper = mount(SourceConfigPanel, {
      global: {
        mocks: {
          $t: (key) => key
        }
      }
    })
  })

  it('renders LX sources', () => {
    expect(wrapper.findAll('[id^="setting_source_"]')).toHaveLength(5)
  })

  it('handles play mode change', async () => {
    const raceCheckbox = wrapper.find('#setting_source_play_mode_race')
    await raceCheckbox.trigger('click')
    // Assert updateSetting was called with race mode
  })
})
```

### Integration Test
```javascript
// Test with real appSetting store
it('persists sourceConfig changes', async () => {
  const { appSetting, updateSetting } = await import('@renderer/store/setting')
  
  // Initial state
  console.log(appSetting['common.sourceConfig'])
  
  // User enables mg source
  updateSetting({
    'common.sourceConfig': JSON.stringify({
      ...JSON.parse(appSetting['common.sourceConfig']),
      mg: { enabled: true, priority: 2 }
    })
  })
  
  // Verify saved
  expect(appSetting['common.sourceConfig']).toContain('"enabled":true')
})
```

## API Reference

### SourceConfigPanel Public Methods
None - all state is internal. Use `appSetting` store instead.

### Exposed Events
None - uses updateSetting() directly for side effects.

### Computed Properties
```javascript
lxSources: {
  id: string,
  name: string
}[] // ['kw', 'tx', 'kg', 'mg', 'wy']

mfPluginsList: BliveMFPluginInfo[]
```

### Handler Functions (Internal)
- `handleSourceEnabledChange(sourceId, enabled)`
- `handleSourcePriorityChange(sourceId, priority)`
- `handleMfPluginEnabledChange(pluginId, enabled)`
- `handleMfPluginPriorityChange(pluginId, priority)`
- `handleImportMfPlugin()`
- `handleRemoveMfPlugin(pluginId)`

## Known Limitations

1. **Priority range**: Fixed to 1-5 (change min/max in template to extend)
2. **No drag-reorder**: Priority is numeric input only
3. **No visual feedback**: Icons/colors don't indicate source availability
4. **No persistence UI**: No save/discard buttons (auto-saves)
5. **No undo**: Changes cannot be reverted (could add via store actions)

## Related Files

| File | Purpose |
|------|---------|
| `defaultSetting.ts` | Default sourceConfig value |
| `app_setting.d.ts` | TypeScript types for AppSetting |
| `blive/state.ts` | MF plugin state definition |
| `setting.ts` | Store actions (updateSetting) |
| `en-us.json, zh-cn.json, zh-tw.json` | i18n keys |

## Support & Contribution

For issues or improvements:
1. Check ARCHITECTURE.md for data flow details
2. Check REFACTORING.md for refactoring context
3. Review SourceConfigPanel.vue inline comments
4. Test with all language files

---

Last Updated: 2024
Component Version: 1.0.0
