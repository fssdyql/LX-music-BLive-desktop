# Architecture & Data Flow

## Component Hierarchy

```
SettingBasic.vue (Parent Page Component)
├── ThemeSelectorModal
├── ThemeEditModal
├── PlayTimeoutModal
├── UserApiModal
└── SourceConfigPanel (NEW)
    ├── Play Mode Selector
    │   └── Radio Checkboxes (race/quality)
    ├── LX Built-in Sources Section
    │   └── Source Items (kw, tx, kg, mg, wy)
    │       ├── Enable/Disable Checkbox
    │       └── Priority Input (1-5)
    └── Music Framework Plugins Section
        ├── Import Button
        └── Plugin Items (dynamic)
            ├── Enable/Disable Checkbox
            ├── Priority Input (1-5)
            └── Remove Button
```

## Data Flow

### Initial Load
```
1. App starts
2. SettingBasic.vue mounts
3. SourceConfigPanel mounts
4. sourceConfig = reactive({})
5. Parse appSetting['common.sourceConfig'] JSON
6. If invalid → use defaults
7. Display in UI
```

### User Interaction
```
User Action → Handler → State Update → saveSourceConfig() → updateSetting() → Persist to Disk
                          │
                          └─→ JSON.stringify()
```

### Example: Enable Source
```
User clicks checkbox for "kw"
  ↓
handleSourceEnabledChange('kw', true)
  ↓
sourceConfig['kw'].enabled = true
  ↓
saveSourceConfig()
  ↓
configJson = JSON.stringify(sourceConfig)
  ↓
updateSetting({ 'common.sourceConfig': configJson })
  ↓
Saved to appSetting and persisted to disk
```

## State Management

### SourceConfigPanel Internal State
```javascript
const sourceConfig = reactive({
  kw: { enabled: boolean, priority: number },
  tx: { enabled: boolean, priority: number },
  kg: { enabled: boolean, priority: number },
  mg: { enabled: boolean, priority: number },
  wy: { enabled: boolean, priority: number },
  [mfPluginId]: { enabled: boolean, priority: number }
})
```

### Store Integration
```javascript
appSetting['common.sourcePlayMode']  // 'race' | 'quality'
appSetting['common.sourceConfig']     // JSON string of sourceConfig
bliveState.mfPlugins                  // Array<BliveMFPluginInfo>
```

## API Mapping

### LX Built-in Sources
```
Source ID  →  Display Name
─────────────────────────
'kw'  →  KuwoMusic
'tx'  →  QQ Music
'kg'  →  KuGou
'mg'  →  MiGu
'wy'  →  NetEase
```

### Music Framework
```
MF Plugin Data Structure (from bliveState):
{
  id: string (unique plugin ID)
  platform: string (display name)
  version: string (plugin version)
}
```

## Event Flow Diagram

```
                    ┌─────────────────────────────────┐
                    │    SourceConfigPanel.vue        │
                    │                                 │
    ┌───────────────┤  - sourceConfig (reactive)     │
    │               │  - mfPluginsList (computed)    │
    │               │  - lxSources (computed)        │
    │               └─────────────────────────────────┘
    │                        ↑      ↑      ↑
    │                        │      │      │
    │          ┌─────────────┘      │      └──────────────┐
    │          │                    │                     │
    │    Watchers &         UI Events              Store Integration
    │    Computed           ───────────
    │          │          - checkbox    updateSetting()
    │          │          - input       │
    │   watch  │          - button      appSetting
    │   ()     │                        │
    │          └──────────→ Handlers    updateSetting()
    │                      │            │
    │                      │ saveSourceConfig()
    │                      │ │
    │                      └─┴──→ JSON.stringify()
    │
    └──────────────────→ Update appSetting['common.sourceConfig']
```

## Message Sequence

### On MF Plugin Import
```
User clicks "Import Plugin"
    ↓
handleImportMfPlugin()
    ↓
importMfPlugin() [from store]
    ↓
Dialog: Open file picker
    ↓
Plugin file selected
    ↓
import success?
    YES:
        bliveState.mfPlugins updated
        new plugin added to sourceConfig with defaults
        saveSourceConfig()
        Dialog: "Plugin imported successfully"
    
    NO:
        Dialog: "Failed to import: {error}"
```

### On MF Plugin Remove
```
User clicks "Remove" button for plugin
    ↓
handleRemoveMfPlugin(pluginId)
    ↓
removeMfPlugin(pluginId) [from store]
    ↓
Plugin removed from bliveState.mfPlugins
    ↓
delete sourceConfig[pluginId]
    ↓
saveSourceConfig()
    ↓
UI updates automatically
```

## Error Handling

```
JSON Parse Error
    ↓
    └─→ Catch block: console.error()
        └─→ Use default config:
            {
              "kw": { enabled: true, priority: 0 },
              "tx": { enabled: true, priority: 1 },
              ... (all LX sources with defaults)
            }
```

## Configuration Persistence

```
app lifecycle:
  ↓
appSetting loaded from disk
  ↓
SettingBasic.vue mounts
  ↓
SourceConfigPanel mounted
  ↓
sourceConfig = parse(appSetting['common.sourceConfig'])
  ↓
User makes changes
  ↓
updateSetting() called
  ↓
Change sent to main process
  ↓
main process saves to config file
  ↓
app restart OR
hot reload → watch() triggers reinit
```

## Reactive Dependency Graph

```
appSetting['common.sourcePlayMode']
           ↓
      [updateSetting()]
           ↓
    User Changes Play Mode

appSetting['common.sourceConfig']
           ↓
      [watch() triggers]
           ↓
      [initSourceConfig()]
           ↓
    sourceConfig updated

bliveState.mfPlugins
           ↓
      [computed: mfPluginsList]
           ↓
    Template re-renders
```

## Fallback & Recovery

| Scenario | Action | Result |
|----------|--------|--------|
| Invalid JSON in sourceConfig | Parse error caught | Use hardcoded defaults |
| Missing source in JSON | Not found in sourceConfig | Create with default values |
| Corrupted appSetting | Application startup | Main store provides defaults |
| Plugin file invalid | importMfPlugin fails | User sees error dialog |

## Performance Considerations

- **Reactive object**: sourceConfig is small (usually <5 sources + plugins)
- **Watch optimization**: Only watching appSetting['common.sourceConfig'] string
- **Computed optimization**: mfPluginsList, lxSources use computed()
- **JSON stringify**: Called only on user change (debounced by updateSetting batching)

## Locale Support

Translation keys used throughout the component:
- `setting__basic_source_play_mode`
- `setting__basic_source_play_mode_race`
- `setting__basic_source_play_mode_quality`
- `setting__basic_source_lx_sources`
- `setting__basic_source_priority`
- `setting__basic_source_mf_plugins`
- `setting__basic_source_config_tip`
- `setting__blive_mf_import`
- `setting__blive_mf_import_success`
- `setting__blive_mf_import_failed`
- `setting__blive_remove`
- `setting__blive_mf_empty`

Fallback English text provided in template for graceful degradation if keys missing.
