export const ANDROID_HOME = '/workspace-home'
export const ANDROID_WORKSPACES = [
  { to: '/studio', number: 1, name: '自由合成', description: '用人物、服饰和姿势参考自由组合。' },
  { to: '/studio2', number: 2, name: '固定角色换装／换姿势', description: '从角色母版出发，只改选中的项目。' },
  { to: '/studio3', number: 3, name: '生成角色卡与三视图', description: '用同一造型母版生成设定卡、妆发细节或独立三视图。' },
  { to: '/studio4', number: 4, name: '通用文生图', description: '从提示词生成图片，也可以附加参考图。' },
] as const
export const ANDROID_LAST_WORKSPACE_KEY = 'android-personal:last-workspace:v1'
export const getAndroidWorkspace = (path: unknown) => ANDROID_WORKSPACES.find(item => item.to === path)
export function readLastAndroidWorkspace(storage: Pick<Storage, 'getItem'>) {
  try { return getAndroidWorkspace(storage.getItem(ANDROID_LAST_WORKSPACE_KEY)) }
  catch { return undefined }
}
export function rememberAndroidWorkspace(path: string, storage: Pick<Storage, 'setItem'>) {
  if (!getAndroidWorkspace(path)) return
  try { storage.setItem(ANDROID_LAST_WORKSPACE_KEY, path) }
  catch { /* Last-workspace preference is optional. */ }
}
