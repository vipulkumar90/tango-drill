/** Hand-made groups of visually confusable kanji (JLPT N5-N2). Each group = chars that look alike. */
const HAND_GROUPS: string[] = `
土士 末未 本末 木本 持待特寺 時詩侍 検験険 己已巳 目自 白百 休体 午牛 万方 刀力 刀刃 人入 大犬太 今令
令冷鈴 構購講 日曰 田由甲申 干千于 川州 少小 矢失 天夫 板坂版 阪坂 幸辛 鳥烏 暑署者 議義儀 週周 億憶
積績 貸貨 練錬 係系 緑縁 候侯 説脱税 低底 技枝肢 折析 割害 菜採彩 軽経径 招昭紹照 清晴情精静 洋羊
地池 右石 王玉主 九丸 見貝 母毎 毎海悔 聞問間 間閑 開閉 北比 氷永 水氷 住注柱 往住 理里埋 動働 免勉
暮墓慕募 悪亜 点店 借惜 約的釣 反返 悩脳 浅残銭 鏡境 場湯傷 観勧歓 管官 輸愉 倫輪論 識職織 頃項
求球救 栄営 荷何 提堤 複復腹 副福富 紅虹江 功巧攻 弟第 陽揚楊 期基旗 敬警驚 感憾 創倉 暖援緩 治冶
燃然 彼被波 汗汁 衣表 暴爆 侵浸寝 寸才 忙忘 作昨 考老孝 授受 苦若 親新 単戦弾 逃挑桃 勢熱 勤謹
構溝 壊懐 賞償 属嘱 衝衡 護獲穫 悲非 態熊
`
  .trim()
  .split(/\s+/)

/** Curated look-alike sets that learners really mix up (written by hand, all inside the 2,230 N1-and-below kanji).
 *  Mostly short kanji with no component neighbours (息 条 天 末 ...). */
export const CURATED_GROUPS: string[] = `
息自心 息恩 息憩 条余 条係 条乗 天大 天夫 天矢 末未 末抹 土士 工土 工江 干千 干平 干午 刀刃 刀分 刀万
人入 入八 人又 大犬太 大丈 目日自 日白 白百 白自 百首 心必 待持特 侍待 矢失 休体 団困 囲困 因困 因大 切功 切仰 液夜
洗先 洗酒 午牛 午千 問間聞 問門 問向 検験 検険 貝見 買売 売読 続売 万方 右石 右布 外夕 外処 分今 冷令 冷冶 径経
雲雪 雲雷 力方 加力 円内 内肉 内丙 円同 牛手 手毛 手千 毛七 気汽 先光 先失 元完 元兄 兄況 兄見 史吏 史使 使便 吏更
更便 写与 写字 字宇 宇守 守字 安字 家衣 室空 宅宇 究空 空窓 向同 回向 由申 角用 通痛 痛病 病疲 波破 皮彼 被披 波般
般船 船舶 根恨 限眼 眼根 時待 寺持 語話 話活 活括 舌話 読続 続絶 紙低 紙氏 氏民 民眠 眠眼 草早 早卓 卓草 朝期 朝潮
期欺 暗音 音意 夏憂 冬各 各名 各客 客容 全金 命令 命今 念今 思恩 恩因 患忠 怒努 努奴 奴如 如女 好如 妹味 味未 市布
帰婦 遠園 速束 束東 東車 重動 動勤 勤勧 予矛 矛務 務労 学字 学覚 覚党 党当 当尚 省少 小少 夫失 失先 犬状 状伏 伏代
代伐 代貸 代式 式試 試誌 誌志 志忘 含吟 吟今 余除 除徐 徐叙 途塗 図団 固個 固古 古苦 在存 在友 友反 返辺 迎仰 抑迎
迎近 近折 近斤 断継 統充 充流 紀記 記起 起走 越超 過遇 週調 調周 調訪 訪防 防妨 妨坊 坊防 放防 放訪 旅族 旅旋 捨拾
拾給 給絡 絡路 路各 露路 荒慌 抗坑 航抗 航般 幼幻 支技 枚牧 牧収 収改 改攻 攻功 政征 延廷 廷庭 逃跳 側測 測則
則財 財材 材村 材才 寸村 付府 府符 幅副 貧分 賃貸 賃任 任妊 任仕 仕士 国圏 圏巻 巻券 券拳 儀犠 成城 城域 減滅
減感 滅威 成戒 戒械 機幾 熟熱 軍運 運連 連違 違偉 衛違 衛街 街術 術述 迷述 迷送 送関 関間 関開 斗料 料科 科秒 秒砂
砂沙 妙砂 粉紛 紛雰 祖組 祖助 助且 且旦 旦但 担旦 担単 胆担 胃冒 冒昌 晶品 品区 区医 医匹 監艦 艦鑑 鐘重 鉱鋼 鋼綱
綱網 罪罰 罰署 置値 値植 植殖 直値 直置 植直 昔借 腐府 腸場 腸湯 腰要 腰票 票標 標漂 者諸 者暑 夫天 末末
`
  .trim()
  .split(/\s+/)
  .filter((g) => new Set(g).size === [...g].length && [...g].length >= 2)

/** All groups (hand-made + curated), no duplicates by character set. */
export const LOOKALIKE_GROUPS: string[] = (() => {
  const seen = new Set<string>()
  return [...HAND_GROUPS, ...CURATED_GROUPS].filter((g) => {
    const k = [...g].sort().join('')
    return !seen.has(k) && !!seen.add(k)
  })
})()

export const LOOKALIKE: Map<string, string[]> = (() => {
  const m = new Map<string, Set<string>>()
  for (const g of LOOKALIKE_GROUPS) {
    const cs = [...g]
    for (const c of cs) {
      if (!m.has(c)) m.set(c, new Set())
      for (const d of cs) if (d !== c) m.get(c)!.add(d)
    }
  }
  return new Map([...m].map(([k, v]) => [k, [...v]]))
})()
