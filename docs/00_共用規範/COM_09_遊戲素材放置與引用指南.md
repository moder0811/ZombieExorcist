# 遊戲素材放置與引用指南

供 Claude 修改《天師鬥僵屍》的玩法與接入素材時查閱。專案根目錄是 `D:\project\Zombie Exorcist`。

## 遊戲成品放哪裡

| 素材 | 專案內的放置位置 | 遊戲程式的引用範例 |
|---|---|---|
| 角色立繪、背景、道具圖 | `public/art/` | `art/ghost-bride.webp`、`art/mortuary.webp` |
| 首頁配樂 | `public/audio/` | `audio/ghost-bride-title.wav` |
| 鬼新娘戰鬥配樂、轉場、尾奏和語音 | `public/audio/bride/` | `audio/bride/phase-1.wav`、`audio/bride/voice-turn.wav` |

`public/` 是發行時會隨遊戲一起提供的靜態素材目錄。現有程式使用相對路徑（以遊戲頁面為起點組成的路徑），因此引用從 `art/` 或 `audio/` 開始。

載入圖片可沿用 [遊戲主程式](../src/main.ts) 的做法：

```ts
this.load.image('bride', 'art/ghost-bride.webp');
```

第一個值 `bride` 是程式用來找這張圖的識別名稱，第二個值是實際檔案路徑。戰鬥音樂和台詞沿用 [音訊播放程式](../src/battleMusic.ts) 與現有事件。

## 目前可引用的鬼新娘素材

| 用途 | 遊戲程式的引用路徑 |
|---|---|
| 常態、露臉受擊 | `art/ghost-bride.webp`、`art/ghost-bride-recoil.webp` |
| 敗北正面、背面 | `art/ghost-bride-defeated-front.webp`、`art/ghost-bride-defeated-rear.webp` |
| 戰鬥一階、二階 | `audio/bride/phase-1.wav`、`audio/bride/phase-2.wav` |
| 二階轉場、末段急鼓 | `audio/bride/turn.wav`、`audio/bride/pressure.wav` |
| 勝利、落敗尾奏 | `audio/bride/win.wav`、`audio/bride/loss.wav` |
| 入場、反斥、二階台詞 | `audio/bride/voice-entry.wav`、`audio/bride/voice-retort.wav`、`audio/bride/voice-turn.wav` |

## 後續新增素材

- 立繪原稿用 PNG（可保留透明背景的圖片格式），放在 [art-source](../art-source/)。接進遊戲的版本用 WebP（適合網頁載入的壓縮圖片格式），放在 [public/art](../public/art/)。
- 音樂和配音的製作腳本、原始取樣及授權紀錄放在 [audio-source](../audio-source/)。音訊成品用 WAV（音訊檔格式），放在 [public/audio](../public/audio/)。
- 更新同一用途的素材時，沿用已接入的檔名。新增角色、姿勢或台詞時，由素材交付方提供成品檔名與引用路徑，Claude 依對應的玩法事件接入。

角色外觀比對見 [鬼新娘角色設定卡](10_鬼新娘角色設定卡.md)，配樂與語音製作見 [鬼新娘配樂與配音製作說明](12_鬼新娘配樂與配音製作說明.md)。
