import { createFileRoute, Link } from '@tanstack/react-router'
import { isAndroidStudio } from '@/lib/androidStudio'
import { characterManagementSearch } from '@/lib/androidCharacterNavigation'
import { Studio2Page } from './studio2'

export const Route = createFileRoute('/characters')({
  staticData: { title: '人物资产管理' },
  validateSearch: characterManagementSearch,
  component: CharacterManagement,
})
function CharacterManagement() {
  const search = Route.useSearch()
  return isAndroidStudio() ? <Studio2Page assetSearch={search} /> : <Link to="/studio">返回合成台</Link>
}
