import { ANDROID_IMAGE_MODELS, getAndroidProvider, type AndroidProvider } from './androidStudio'
import { defaultBodyProfile, normalizeBodyProfile, type BodyProfile } from './bodyProfile'
import { idbRead, idbWrite, idbWriteMany } from './idbStorage'

export type StoredImage = { id: string; bytes: number }
export type SketchMasterSources = {
  sketch: StoredImage; portrait: StoredImage; outfit: StoredImage; original: StoredImage
  prompt: string; model: string; quality: string; size: string
}
export type CharacterVersion = {
  number: number; createdAt: number
  identity: StoredImage; master: StoredImage; shape?: StoredImage; body?: BodyProfile
  sourceHistoryId?: string; sketchSources?: SketchMasterSources
}
export type CharacterAsset = { id: string; name: string; description: string; versions: CharacterVersion[] }
export const CHANGES = { outfit: '服饰与配饰', pose: '动作', background: '背景', light: '光影', style: '画风' } as const
export type Change = keyof typeof CHANGES
export type ExtraKind = 'background' | 'light' | 'style'
export type ExtraReference = { kind: ExtraKind; image: StoredImage }
export const STUDIO2_POSE_FACINGS = {
  auto: '跟随姿势参考',
  rear: '正背面（不回头）',
  'rear-lookback': '背面回眸',
} as const
export type Studio2PoseFacing = keyof typeof STUDIO2_POSE_FACINGS

const POSE_FACING_RULES: Record<Exclude<Studio2PoseFacing, 'auto'>, string> = {
  rear: '人物朝向：正背面。头部、肩胸和骨盆都背向镜头。头部不回转，不出现正脸或侧脸；只呈现当前取景内可见的后脑、后颈与背部。',
  'rear-lookback': '人物朝向：背面回眸。肩胸和骨盆仍背向镜头，只转动头部自然回眸。只呈现自然转头角度下可见的脸部，不转动躯干来露出正脸。',
}

const UPRIGHT_POSE_RULE = '人物直立（独立站立）：让人物离开原支撑物，躯干自然直立，重心落在承重脚或两脚之间；画内可见的承重脚鞋底实踩地面。背、臀和手肘不再倚靠墙面、椅背或台面。与姿势参考或动作文字冲突时，以独立直立和落地支撑为准；保留相容的朝向、脚位和自然屈膝。只改关节角度与支撑，不拉长腿、不抬高髋位、不收窄臀胯，不为展示站姿改变机位或裁切。'

export type Studio2Draft = {
  assetId: string; version: number; changes: Change[]; outfit?: StoredImage; pose?: StoredImage
  outfitMode?: 'image' | 'style-only'; outfitStyle?: string
  followPoseFraming?: boolean
  uprightPose?: boolean
  poseFacing?: Studio2PoseFacing
  modestCoverage?: boolean
  extras: ExtraReference[]; descriptions: Partial<Record<Change, string>>
  provider?: AndroidProvider // Legacy drafts and histories default to GPT.
  model: string; size: string; quality: string
}
type Role = 'master' | 'identity' | 'shape' | 'outfit' | 'pose' | ExtraKind
export const STUDIO2_ROLE_LABELS: Record<Role, string> = {
  master: '造型母版', identity: '身份', shape: '形体基准', ...CHANGES,
}
type OrderedReference = { image: StoredImage; roles: Role[] }
export type Studio2History = {
  id: string; createdAt: number; assetName: string; version: CharacterVersion
  draft: Studio2Draft; references: OrderedReference[]; prompt: string; result: StoredImage
}
export type Studio2State = { schema: 1; assets: CharacterAsset[]; history: Studio2History[]; draft: Studio2Draft }
const KEY = 'android_studio2_personal_v1'
export const MODEL_SIZES = ['auto', '1024x1024', '1024x1536', '1536x1024'] as const
export const MODEL_QUALITIES = ['auto', 'low', 'medium', 'high'] as const
const maxSource = 5 * 1024 * 1024
const maxInput = 24 * 1024 * 1024
const maxResult = 16 * 1024 * 1024
export function emptyStudio2(model: string): Studio2State {
  return { schema: 1, assets: [], history: [], draft: {
    assetId: '', version: 0, changes: ['outfit'], followPoseFraming: false, modestCoverage: false, extras: [], descriptions: {},
    model: ANDROID_IMAGE_MODELS.some(m => m.value === model) ? model : ANDROID_IMAGE_MODELS[0].value,
    size: '1024x1536', quality: 'medium',
  } }
}

export function makeCharacterVersion(input: Omit<CharacterVersion, 'number' | 'createdAt'>, asset?: CharacterAsset, now = Date.now()): CharacterVersion {
  return {
    number: (asset?.versions.reduce((max, version) => Math.max(max, version.number), 0) ?? 0) + 1, createdAt: now, identity: { ...input.identity }, master: { ...input.master },
    ...(input.shape && { shape: { ...input.shape } }),
    ...(input.sketchSources && { sketchSources: {
      ...input.sketchSources, sketch: { ...input.sketchSources.sketch }, portrait: { ...input.sketchSources.portrait },
      outfit: { ...input.sketchSources.outfit }, original: { ...input.sketchSources.original },
    } }),
    body: normalizeBodyProfile(input.body), sourceHistoryId: input.sourceHistoryId,
  }
}

/** Only the recorded generation source may be the implicit version target. */
export function studio2ResultMasterTarget(assets: CharacterAsset[], result: Pick<Studio2History, 'draft' | 'version'>) {
  const { assetId, version } = result.draft
  const asset = assets.find(row => row.id === assetId)
  const base = asset?.versions.find(row => row.number === version && row.master.id === result.version.master.id)
  return asset && base && base.number === result.version.number ? { assetId, version: base.number } : undefined
}

/** Preset the normal version editor with a new master, keeping only standalone references. */
export function historyMasterVersionDefaults(master: StoredImage, base?: CharacterVersion, body?: BodyProfile) {
  return {
    master,
    identity: base?.identity && base.identity.id !== base.master.id ? base.identity : master,
    shape: base?.shape && base.shape.id !== base.master.id ? base.shape : undefined,
    body: normalizeBodyProfile(body ?? base?.body) ?? defaultBodyProfile(false),
  }
}

/** Generate a reviewable sketch from one photo, not from other master references. */
export function planPhotoLineArt(input: { photo?: StoredImage; model: string; quality: string }) {
  const { photo, model, quality } = input
  if (!photo) throw Error('请先选择要转换的照片')
  if (photo.bytes <= 0 || photo.bytes > maxSource) throw Error('参考图大小超出限制，请换用较小图片')
  if (!ANDROID_IMAGE_MODELS.some(item => item.value === model) || !(MODEL_QUALITIES as readonly string[]).includes(quality)) {
    throw Error('请选择安卓版支持的 OpenAI 模型和输出参数')
  }
  const prompt = [
    '将唯一输入照片转换为白底黑线的人体轮廓稿，供比对可见人体比例。必须是不透明的纯白背景、清晰黑线，不用透明背景或反色。只改变画法，不重新设计人物。',
    '保持原图的视角、动作、可见范围、头身比例、肩宽、腰胯外轮廓和四肢相对长度。不瘦身、不拉腿、不旋转视角。画布比例不同时用白底留边，不拉伸、不裁掉原本可见的部分。',
    '去掉背景、颜色、阴影、衣物纹饰和非必要褶皱。用清晰、连续的线条描绘可见轮廓及主要关节位置，保留必要的衣物边界与遮挡关系。',
    '遵循原图衣物覆盖；只描绘可见信息，不移除衣物，不推断衣物下方的轮廓，不补画原图之外或被遮挡的部分。不要加文字、标线或水印。',
  ].join('\n\n')
  return { images: [photo], prompt, model, size: 'auto', quality }
}

/** Candidate creation deliberately has no pre-existing photo master. */
export function planSketchMaster(input: { sketch?: StoredImage; portrait?: StoredImage; outfit?: StoredImage; model: string; quality: string }) {
  const { sketch, portrait, outfit, model, quality } = input
  if (!sketch || !portrait || !outfit) throw Error('请先选齐全身线稿、人像和服饰')
  const images = [sketch, portrait, outfit]
  if (new Set(images.map(image => image.id)).size !== 3) throw Error('线稿、人像和服饰应分别使用不同的图片')
  if (images.some(image => image.bytes <= 0 || image.bytes > maxSource)) throw Error('参考图大小超出限制，请换用较小图片')
  if (!ANDROID_IMAGE_MODELS.some(item => item.value === model) || !(MODEL_QUALITIES as readonly string[]).includes(quality)) {
    throw Error('请选择安卓版支持的 OpenAI 模型和输出参数')
  }
  const prompt = [
    '生成一张写实全身人物照片，作为待确认的人物母版。三张图职责互不替代。',
    '图1是身体比例与可见体型轮廓的唯一来源：保留其头身比例、肩宽、躯干与四肢的相对长度、腰胯轮廓。只取形体，不复制线条画风、面部、服饰、姿势或背景。对线稿未表达的侧面厚度不推断具体尺寸。',
    '图2只提供人物身份：脸型、五官、发型、发色和基础肤色。不采用该图的身材、姿势、服饰或背景。',
    '图3只提供服装和配饰的款式、颜色、层次、面料与细节。让衣物自然适配图1的形体，不继承服饰模特的人体比例或轮廓。对未明确可见的衣面，使用与原设计连贯的不透明面料，不自行添加开口或镂空。',
    '正面全身，从头到脚均在画面内，自然站立，双臂稍离躯干。简洁纯色背景，柔和均匀光照，避免广角拉伸。不要为适配服饰而改变身体。只输出一张照片，不加文字或水印。',
  ].join('\n\n')
  return { images, prompt, model, size: '1024x1536', quality }
}

/** 1030 followed the camera only when it actually sent a pose-role image. */
export function restoreStudio2Draft({ draft, references }: Pick<Studio2History, 'draft' | 'references'>): Studio2Draft {
  if (typeof draft.followPoseFraming === 'boolean') return { ...draft }
  const poseId = draft.pose?.id
  const followPoseFraming = Boolean(poseId && draft.changes.includes('pose') &&
    references.some(({ image, roles }) => image.id === poseId && roles.includes('pose')))
  return { ...draft, followPoseFraming }
}

/** Catch direct instructions in the outfit field that cancel a selected pose.
 * Don't interpret garment descriptors or try to infer arbitrary natural-language conflicts. */
export function studio2OutfitPoseConflict(draft: Studio2Draft): string | undefined {
  if (!draft.changes.includes('outfit') || !draft.changes.includes('pose')) return undefined
  const text = (draft.outfitMode === 'style-only' ? draft.outfitStyle : draft.descriptions.outfit) ?? ''
  const clauses = text.normalize('NFKC').split(/[，,。；;！!？?\n]/)
  const retainPose = /^(?:请|务必|必须|需要|同时|并|以及)*(?:保持|保留|沿用|照搬|维持|锁定)(?:原本|原有|原来的?|当前的?|母版的?|母本的?|底图的?|图\s*1\s*的?)?\s*(?:站姿|坐姿|姿势|动作|重心)/
  const unchangedPose = /^(?:请|务必|必须)*(?:不(?:要)?(?:改(?:变|动)?|调整|更换|换)|别(?:改|换))\s*(?:原本|原有|母版的?|母本的?|底图的?)?\s*(?:站姿|坐姿|姿势|动作)/
  const onlyOutfit = /^(?:请|务必|本次|这次)*(?:只|仅)(?:需要|要)?(?:更换|换|调整|修改)\s*(?:服饰|服装|衣服|穿搭|装束)(?:与配饰|和配饰)?$/
  if (clauses.some(clause => {
    const clean = clause.trim()
    return retainPose.test(clean) || unchangedPose.test(clean) || onlyOutfit.test(clean) ||
      /^(?:keep|preserve|retain) (?:the )?(?:original|master|base)(?: image)?(?:'s)? (?:pose|stance|posture)\b|^(?:do not change the pose|only change (?:the )?(?:clothing|outfit))\b/i.test(clean)
  })) return '已同时勾选「服饰与配饰」和「动作」，但服饰说明要求只换衣或保留原动作。请删除这类限制，只写服装；要保留原动作则取消勾选「动作」。'
  return undefined
}

export function planFixedEdit(draft: Studio2Draft, version?: CharacterVersion) {
  if (!version) throw Error('请先选定已确认的人物母版')
  const has = (key: Change) => draft.changes.includes(key)
  const modestCoverage = draft.modestCoverage === true
  if (!modestCoverage && !has('outfit') && !has('pose') && !has('background') && !has('light') && !has('style')) throw Error('请选择本次需要修改的属性')
  const provider = getAndroidProvider(draft.provider ?? 'gpt')
  if (!provider || !provider.models.some(m => m.value === draft.model)) throw Error('请选择当前厂商支持的模型')
  const isGpt = provider.id === 'gpt'
  if (isGpt && (!(MODEL_SIZES as readonly string[]).includes(draft.size) ||
      !(MODEL_QUALITIES as readonly string[]).includes(draft.quality))) throw Error('请选择安卓版支持的 OpenAI 输出参数')
  const poseOutfitConflict = studio2OutfitPoseConflict(draft)
  if (poseOutfitConflict) throw Error(poseOutfitConflict)
  const outfitAndPose = has('outfit') && has('pose')
  const uprightPose = has('pose') && draft.uprightPose === true
  const notes = (key: Change) => (draft.descriptions[key] || '').trim()
  const styleOnly = has('outfit') && draft.outfitMode === 'style-only'
  const outfitStyle = styleOnly ? draft.outfitStyle?.trim() : undefined
  if (styleOnly && !outfitStyle) throw Error('请先填写款式描述；「只取款式」不会从参考图自动提取')
  for (const key of Object.keys(CHANGES) as Change[]) {
    if ((key === 'outfit' && styleOnly) || (key === 'pose' && uprightPose)) continue
    const hasImage = (key === 'outfit' && draft.outfit) || (key === 'pose' && draft.pose) || draft.extras.some(item => item.kind === key)
    if (has(key) && !notes(key) && !hasImage) throw Error(`请为「${CHANGES[key]}」填写目标或选择参考图`)
  }

  const references: OrderedReference[] = []
  const add = (image: StoredImage, role: Role) => {
    const existing = references.find(ref => ref.image.id === image.id)
    if (existing) {
      if (!existing.roles.includes(role)) existing.roles.push(role)
      return references.indexOf(existing) + 1
    }
    references.push({ image, roles: [role] })
    return references.length
  }
  const master = add(version.master, 'master')
  const identity = add(version.identity, 'identity')
  const separateIdentity = identity !== master
  const shape = version.shape ? add(version.shape, 'shape') : master
  const outfit = has('outfit') && !styleOnly && draft.outfit ? add(draft.outfit, 'outfit') : 0
  const pose = has('pose') && draft.pose ? add(draft.pose, 'pose') : 0
  const followFraming = Boolean(pose) && draft.followPoseFraming === true
  const facing = has('pose') && (draft.poseFacing === 'rear' || draft.poseFacing === 'rear-lookback')
    ? POSE_FACING_RULES[draft.poseFacing] : undefined
  const changes = [...(separateIdentity ? ['按身份参考应用面部与发型'] : []), ...draft.changes.map(key => CHANGES[key]), ...(modestCoverage ? ['必要的衣物遮盖'] : []), ...(followFraming ? ['镜头与构图'] : [])]
  const extras = draft.extras.filter(ref => has(ref.kind)).map(({ kind, image }) => ({ kind, index: add(image, kind) }))
  if (styleOnly && draft.outfit && references.some(ref => ref.image.id === draft.outfit?.id)) {
    throw Error('本地服饰对照图也被选为其他发送角色。请调整重复引用，再检查实际发送列表')
  }
  if (references.length > provider.limit) throw Error(`${provider.name} 最多发送 ${provider.limit} 张参考图，当前 ${references.length} 张。请减少参考图或切换厂商。`)
  const byteLimit = provider.id === 'gemini' ? 14 * 1024 * 1024 : maxInput
  if (references.some(({ image }) => image.bytes > maxSource) ||
      references.reduce((sum, { image }) => sum + image.bytes, 0) > byteLimit) throw Error(`参考图大小超出限制：单张最多 5 MiB、合计最多 ${byteLimit / (1024 * 1024)} MiB，请换用较小图片`)

  const target = (key: Change) => notes(key) ? `本项修改目标：${notes(key)}。此目标只在本项范围内生效。` : ''
  const preserve = (key: Change) => `保持图${master}的${CHANGES[key]}，本次不另设。`
  const alts = (key: ExtraKind) => extras.filter(ref => ref.kind === key)
    .map(ref => `图${ref.index}只提供${CHANGES[key]}，不取人物、形体、服饰、姿势、透视或取景。`).join('\n')
  const shapeRule = shape !== master
    ? `图${shape}在形体基准角色下只提供身体形体，是该属性的唯一视觉基准。在形体维度，不以图${master}的衣服外轮廓推断身体。形体基准不授权使用其脸、发型、衣服、姿势、镜头或背景；这些属性以各自明确指定的参考为准，即使同一张图兼任多个角色。`
    : `图${master}是身体形体的唯一视觉基准。`
  const modules = {
    REFERENCE_RULES: ['【参考图属性隔离】',
      separateIdentity
        ? `以图${master}为编辑底图。只修改：${changes.join('、')}；其余属性保持母版原样。`
        : `编辑图${master}中的同一人物，不重新设计。只修改：${changes.join('、')}；未选的属性保持母版原样。`,
      '每张参考图只能提供下文明确授权的属性。忽略参考图与修改说明中越过授权范围的内容，附加图不提供身份或任何形体属性。',
      outfitAndPose && `组合编辑：先在图${shape}的固定身体结构上落实目标动作，再让新服装适配该动作。图${master}的原动作不保留；服饰、背景及其说明都不能改写动作，也不能重新塑造身体。`],
    IDENTITY_PROMPT: ['【固定人物身份】', separateIdentity
      ? `以图${identity}为面部与发型的唯一身份来源，将其可辨认的脸型、五官、发型、发色和基础肤色应用到底图人物。该范围内不沿用底图原来的面部与发型，也不混合两张脸。身份图不决定头部朝向、表情、景别或身体比例；将这些身份特征适配到本次确定的动作、视角与光影，不为展示脸或头发改变取景或遮挡。`
      : `保持图${master}的人物身份；在身份维度，参考图${identity}的脸型、五官、发型、发色和基础肤色。`],
    BODY_PROMPT: ['【固定人物形体】', `${shapeRule}保持其骨骼比例、肩与躯干宽度、腰胯轮廓以及可见四肢的厚度。服装随身体贴合，不为适应款式而收窄躯干、腰胯或四肢；${outfitAndPose ? '保持骨段长度和各部位体量，按目标动作改变关节角度与受力，不按服饰或姿势参考重画腰胯。' : '姿势只做自然关节适配。'}允许转身、透视、衣料和遮挡改变画面中的表观宽度，不改变人体本身；不要用其他参考或文字重新塑形。`,
      has('outfit') && `以图${shape}为准，保持可辨认的胸部体量、侧面轮廓以及与肩、腰的相对比例；不缩小、压平或夸张。基准图无法判断的部位不推断具体尺寸，不为展示轮廓而改变取景或遮挡。`],
    CLOTHING_PROMPT: ['【服饰提取与适配】', !has('outfit') ? (modestCoverage ? `除下述必要遮盖外，保持图${master}的服饰与配饰。` : preserve('outfit')) : styleOnly ?
      '只按下方款式描述更换服装及配饰，不从其他参考图借用穿搭。描述只定义服装，不定义人体比例、动作或构图。保留服装剪裁与松量，让衣服适配固定形体；衣物腰头、裤管收放和鞋跟高度不改变骨盆、膝位或腿长。' : outfit ?
      `只采用图${outfit}的服装与配饰，包括款式、颜色、层次与面料；不照搬其模特的身体轮廓或动作。` :
      '按本次服饰目标换装，衣料自然贴合母版体型。',
      styleOnly ? `款式描述：${outfitStyle}` : has('outfit') && target('outfit'),
      has('outfit') && '领口、胸省、松量、面料和剪裁属于服装设计，按本次服饰来源保留。让衣物自然适配固定形体，不把参考服装撑出的胸部轮廓当作人物体型，也不复刻母版旧衣的外轮廓。保留自然的褶皱、垂坠和遮盖。',
      outfitAndPose && '服装随新姿势自然调整接触、遮挡和褶皱。按目标动作中的膝关节适配裤管，保留人物原本的骨段长度，不沿用母版原动作里的关节画面坐标，也不通过缩窄腰胯或腿部来匹配服装参考。',
      has('pose') && `新视角衣物补全：仅在当前取景内，若目标动作露出了服装来源中看不到的衣面，延续${!has('outfit') ? `图${master}的原服装` : outfit ? `图${outfit}的服装` : '已指定的服装'}的面料、颜色、层次和剪裁。对无法确认的前胸、侧边及臀胯衣面，以连贯的不透明衣料保守补齐；不凭空增加开口、镂空、透视或露肤，${modestCoverage ? '除必要遮盖外，保留已经明确可见的款式。' : '不改变已经明确可见的款式。'}画面外或仍被遮挡的位置不补画，不为展示衣物改变动作、体型或取景。`,
      modestCoverage && '严格衣物遮盖：此要求优先于服饰参考、原服饰及局部修改描述。当前取景可见范围内，胸部、臀部和裆部必须由完整、连续、不透明的衣物覆盖。参考未展示的衣面，或原款露肤、透视、开口或镂空导致遮盖不足时，按原服饰色系、材质和层次推断并补上最少量的不透明衣料，例如同色内搭、连续后片或加长下摆。动作与透视变化后仍须保持覆盖；已充分遮盖的衣物保持不变。不要靠道具、手臂、马赛克或改裁切替代衣物；不改变人物身份、形体、姿势或构图，不补画画面之外的部位。'],
    POSE_PROMPT: ['【姿势迁移与镜头构图】', !has('pose') ? preserve('pose') : pose ?
      `从图${pose}提取动作、关节角度、${facing ? '' : '身体朝向、'}重心和接触点。不继承图${pose}的人体比例、外轮廓或服饰。` :
      '将指定动作迁移到母版的人体结构，不改变骨骼比例。',
      outfitAndPose && (pose
        ? `图${pose}是动作的视觉来源。落实其主要关节姿态、${facing ? '' : '身体朝向、'}重心和支撑关系，不回退到母版原动作。`
        : `落实下方动作目标的主要关节姿态、${facing ? '' : '朝向、'}重心和支撑关系，不回退到母版原动作。`),
      facing && `${facing} 人物相对镜头的朝向以此为准；优先于母版、身份图、服饰图、姿势图和动作文字中的不同朝向。不通过转动相机或改变取景来满足朝向；在相容时保留其余动作、左右关系、重心和支撑点。`,
      uprightPose && UPRIGHT_POSE_RULE,
      followFraming ? `镜头与构图跟随图${pose}：保留机位、透视、景别和可见范围；半身不补全全身，不为展示服装而拉远或扩大裁切。` :
        `镜头与构图沿用图${master}的机位、透视、景别和取景范围，不采用姿势参考的裁切或镜头，不因动作变化主动拉近或拉远。`,
      has('pose') && (notes('pose') ? `动作目标（${facing ? '不覆盖上面选定的人物朝向；' : ''}${uprightPose ? '不覆盖直立与落地支撑；' : ''}只描述动作，不改已确定的镜头或构图）：${notes('pose')}。` : '')],
    STYLE_PROMPT: ['【背景、光影与画风】', ...(['background', 'light', 'style'] as const).flatMap(key =>
      has(key) ? [alts(key), target(key)] : [preserve(key)]), '表现方式不得改动已确定的比例、可见范围或镜头透视。'],
    OUTPUT_PROMPT: ['【最终输出约束】', separateIdentity
      ? `保持自然解剖、接触点、透视及服装褶皱。核对${facing ? '可见的' : ''}面部与发型来自图${identity}，身体形体以图${shape}为准。只输出一张图片，不加无关文字、水印或标志。`
      : '保持自然解剖、接触点、透视及服装褶皱，保留固定身份及形体。只输出一张图片，不加无关文字、水印或标志。'],
  }
  const prompt = Object.values(modules).map(lines => lines.filter(Boolean).join('\n')).join('\n\n')
  const promptLimit = isGpt ? 32000 : 4000
  if (prompt.length > promptLimit) throw Error(`${provider.name} 最多支持 ${promptLimit} 个提示词字符，请缩短修改说明或切换厂商。`)
  const request = { provider: provider.id, model: draft.model, prompt,
    size: isGpt ? draft.size : '', quality: isGpt ? draft.quality : '' }
  return { references, modules, prompt, request }
}

type PendingImage = { image: StoredImage; value: string; thumb: string }
function imageBytes(value: string, limit: number): Uint8Array {
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match || match[2].length > 4 * Math.ceil(limit / 3)) throw Error('图片格式或大小不受支持')
  const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0))
  const valid = match[1] === 'png'
    ? [137,80,78,71,13,10,26,10].every((n, i) => bytes[i] === n)
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (!valid || bytes.length > limit) throw Error('图片格式或大小不受支持')
  return bytes
}
export async function stageStudio2Image(dataUrl: string, result = false): Promise<PendingImage> {
  let value = dataUrl
  let bytes = imageBytes(dataUrl, maxResult)
  const image = new Image()
  image.src = dataUrl
  try { await image.decode() } catch { throw Error('图片无法读取，请重新选图') }
  const convert = (longEdge: number, quality: number, format = 'image/jpeg') => {
    const scale = Math.min(1, longEdge / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法处理图片')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(format, quality)
  }
  if (!result && bytes.length > maxSource) {
    value = convert(1800, .9)
    bytes = imageBytes(value, maxSource)
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes.buffer as ArrayBuffer)
  const id = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('')
  return { image: { id, bytes: bytes.length }, value, thumb: convert(256, .8, 'image/webp') }
}

export async function stageSketchMasterResult(dataUrl: string) {
  const original = await stageStudio2Image(dataUrl, true)
  const master = original.image.bytes <= maxSource ? original : await stageStudio2Image(dataUrl)
  return { original, master }
}

/** Input is sampled after compositing on white. This detects unusable contrast, not subject fidelity. */
export function lineArtContrastIssue(pixels: Uint8ClampedArray) {
  const count = pixels.length / 4
  let light = 0
  let dark = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const brightness = (299 * pixels[i] + 587 * pixels[i + 1] + 114 * pixels[i + 2]) / 1000
    if (brightness >= 220) light++
    if (brightness < 180) dark++
  }
  if (light < Math.max(1, count * .05)) return '返回的线稿过暗或接近全黑，未采用。'
  if (dark < Math.max(1, count * .0005)) return '返回的线稿近乎空白，没有可辨线条，未采用。'
  return undefined
}

export async function stagePhotoLineArt(dataUrl: string) {
  if (!dataUrl) throw Error('模型未返回线稿图片，未采用。')
  try { imageBytes(dataUrl, maxResult) } catch { throw Error('返回的线稿格式或大小不受支持，未采用。') }
  const image = new Image()
  image.src = dataUrl
  try { await image.decode() } catch { throw Error('返回的线稿无法解码，未采用。') }
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw Error('设备无法处理返回的线稿，未采用。')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)

  const sample = document.createElement('canvas')
  const sampleScale = Math.min(1, 384 / Math.max(canvas.width, canvas.height))
  sample.width = Math.max(1, Math.round(canvas.width * sampleScale))
  sample.height = Math.max(1, Math.round(canvas.height * sampleScale))
  const sampleCtx = sample.getContext('2d', { willReadFrequently: true })
  if (!sampleCtx) throw Error('设备无法检查返回的线稿，未采用。')
  sampleCtx.drawImage(canvas, 0, 0, sample.width, sample.height)
  const issue = lineArtContrastIssue(sampleCtx.getImageData(0, 0, sample.width, sample.height).data)
  if (issue) throw Error(issue)

  // Preview, album export and subsequent reference all start from the same white-background image.
  return stageSketchMasterResult(canvas.toDataURL('image/png'))
}

const imageKey = (image: StoredImage, thumbnail: boolean) => `${KEY}:${thumbnail ? 'thumb' : 'image'}:${image.id}`
let localWrites = Promise.resolve()
function enqueue(write: () => Promise<void>) {
  const operation = localWrites.then(write)
  localWrites = operation.catch(() => {})
  return operation
}
export async function readStudio2() {
  await localWrites
  const [manifest, draft] = await Promise.all([
    idbRead<Omit<Studio2State, 'draft'>>(KEY), idbRead<Studio2Draft>(KEY + ':draft'),
  ])
  return draft ? { ...(manifest ?? { schema: 1 as const, assets: [], history: [] }), draft } : undefined
}
export async function readStudio2Image(image: StoredImage, thumbnail = false) {
  const value = await idbRead<string>(imageKey(image, thumbnail))
  if (!value) throw Error('本机图片读取失败，请重新选图')
  return value
}
// Read the latest manifest inside the existing write queue, leaving the draft and
// shared image blobs intact (a saved master or reference can still use the image).
export function deleteStudio2History(id: string) {
  return enqueue(async () => {
    const manifest = await idbRead<Omit<Studio2State, 'draft'>>(KEY)
    if (!manifest) return
    if (!Array.isArray(manifest.history)) throw Error('无法读取合成台 2 历史')
    const history = manifest.history.filter(item => item.id !== id)
    if (history.length !== manifest.history.length) await idbWrite(KEY, { ...manifest, history })
  })
}
export function writeStudio2Draft(draft: Studio2Draft) {
  return enqueue(() => idbWrite(KEY + ':draft', draft))
}
export function writeStudio2({ draft, ...manifest }: Studio2State, images: PendingImage[] = [], additionalEntries: [string, unknown][] = []) {
  return enqueue(() => idbWriteMany([[KEY, manifest], [KEY + ':draft', draft], ...additionalEntries, ...images.flatMap(item => [
    [imageKey(item.image, false), item.value], [imageKey(item.image, true), item.thumb],
  ] as [string, unknown][])]))
}

/** Views belong to an immutable existing character version. Serialize their
 * image and metadata write with all other Studio 2 writes, without rewriting
 * the existing manifest or draft from a stale page. */
export function writeStudio2VersionData(target: { assetId: string; version: number; masterId: string },
    key: string, value: unknown, images: PendingImage[] = [], expectedRevision: number) {
  return enqueue(async () => {
    const manifest = await idbRead<Omit<Studio2State, 'draft'>>(KEY)
    const version = manifest?.assets.find(asset => asset.id === target.assetId)?.versions
      .find(row => row.number === target.version && row.master.id === target.masterId)
    if (!version) throw Error('该人物版本已不可用，请重新选择。未保存任何视角资料。')
    const previous = await idbRead<{revision:number}>(key)
    if ((previous===undefined?0:previous.revision)!==expectedRevision) throw Error('视角资料已由其他操作更新，请重新读取后再保存。未覆盖资料。')
    await idbWriteMany([[key, value], ...images.flatMap(item => [
      [imageKey(item.image, false), item.value], [imageKey(item.image, true), item.thumb],
    ] as [string, unknown][])])
  })
}
