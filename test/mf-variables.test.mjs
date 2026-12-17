import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVariableStore, getVariableFields } from '../src/main/modules/blive/mfVariables.ts'

test('plugin metadata contains only declared fields, never the supplied values', () => {
  const password = { key: 'password', name: '密码', type: 'password' }
  assert.deepEqual(getVariableFields([
    null, {}, { key: '  ' }, { key: 'url', hint: 'https://' },
    { ...password, value: 'private' }, { key: 'password' },
  ]), [{ key: 'url', hint: 'https://' }, password])
  assert.deepEqual(getVariableFields(undefined), [])
})

test('plugin copies keep separate settings across reload, failed save and removal', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mf-variables-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // 模拟系统密钥存储，不依赖本机凭据或 Electron 进程。
  const storage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: text => Buffer.from(text).reverse(),
    decryptString: data => data.reverse().toString(),
  }
  const store = createVariableStore(() => dir, storage)
  const values = { password: '  spaces  ', searchPath: '/音乐,/Music' }
  store.save('first', values)
  store.save('second', { searchPath: '/other' })
  store.read('first').password = 'edited by plugin'
  assert.deepEqual(store.read('first'), values)
  storage.isEncryptionAvailable = () => false
  assert.throws(() => store.save('first', { password: 'replacement' }))
  assert.deepEqual(store.read('first'), values)
  store.clearCache()
  assert.deepEqual(store.read('first'), values)
  store.remove('first')
  assert.deepEqual(store.read('first'), {})
  assert.deepEqual(store.read('second'), { searchPath: '/other' })
  store.save('second', { searchPath: '' })
  assert.deepEqual(readdirSync(dir), [])
})
