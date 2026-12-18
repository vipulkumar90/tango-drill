/** Hand-made groups of visually confusable kanji (JLPT N5-N2). Each group = chars that look alike. */
export const LOOKALIKE_GROUPS: string[] = `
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
