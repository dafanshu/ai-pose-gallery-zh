import { storageKey, persistedValue } from './runtime'
const DB_NAME = storageKey('pose_atlas_studio_db')
const STORE_NAME = 'kv_store'
const DB_VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function idbRead<T>(key: string): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve(req.result as T | undefined)
      req.onerror = () => reject(req.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}
export async function idbGet<T>(key: string): Promise<T | undefined> {
  try { return await idbRead<T>(key) } catch { return undefined }
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(persistedValue(value), key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // ignore storage errors in private browsing
  }
}

// 确认保存成功的操作必须等待事务提交。
export async function idbWrite<T>(key: string, value: T): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(persistedValue(value), key)
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('浏览器存储写入失败'))
    })
  } finally { db.close() }
}

export async function idbWriteMany(entries: [string, unknown][], deleteKeys: string[] = []): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      for (const key of deleteKeys) store.delete(key)
      for (const [key, value] of entries) store.put(persistedValue(value), key)
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('备份导入失败'))
    })
  } finally { db.close() }
}

/** Delete only the explicitly selected record; report transaction failure. */
export async function idbDelete(key: string): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(new Error('浏览器存储删除失败'))
    })
  } finally { db.close() }
}

export async function idbListPrefix<T>(prefix: string): Promise<T[]> {
  const db = await openDb()
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))
      req.onsuccess = () => resolve(req.result as T[])
      req.onerror = tx.onabort = () => reject(req.error || tx.error)
    })
  } finally { db.close() }
}

export async function idbDeleteMany(keys: string[]): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      for (const key of keys) tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('无法清除本机队列记录'))
    })
  } finally { db.close() }
}

/** One readonly transaction for a bounded batch. Missing keys are not transport errors. */
export async function idbReadMany<T>(keys: readonly string[]): Promise<(T | undefined)[]> {
  if (!keys.length) return []
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const rows = new Array<T | undefined>(keys.length)
      keys.forEach((key, i) => { const req = store.get(key); req.onsuccess = () => { rows[i] = req.result as T | undefined } })
      tx.oncomplete = () => resolve(rows)
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('浏览器存储读取失败'))
    })
  } finally { db.close() }
}
