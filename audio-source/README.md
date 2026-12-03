# 《陰婚夜宴》音訊試聽

## 原創主題草稿

暫名《紅燈引魂》。29.8 秒、82 BPM、立體聲 44.1 kHz。鈴聲、撥弦、低鼓與旋律均由程式合成，沒有第三方錄音取樣。母題使用小三度上行與半音下行，便於拆成預告、主選單與戰鬥變奏。

| 檔案 | 用途 |
|---|---|
| ghost-bride-theme-demo-v01.wav | 初稿，保留供比對 |
| ghost-bride-theme-demo-v02.wav | 連奏草稿。主旋律使用連續相位、滑音與漸出 |
| render_ghost_bride_theme.py | 可重製的編曲與音色合成程式，使用 Python 與 NumPy |

## 免費候選素材

| 檔案 | 作者與授權 | 候選用途 |
|---|---|---|
| reference/haunted-track-minor.mp3 | Gena Sealov，來源標示 CC0 | 臨時環境配樂 |
| reference/kenney-impact-bell.ogg | Kenney Impact Sounds，原包標示 CC0 | 引魂鈴、破咒音效的疊音候選 |

來源：[Haunted Track](https://opengameart.org/content/haunted-track) · [Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds) · [鈴聲檔案鏡像](https://cc0-sounds.exi.software/download/kenney_impactsounds/)

取得日為 2026-12-02。Kenney 原站整包下載回傳 HTTP 403，改從公開鏡像取得單顆鈴聲。候選素材未混入原創旋律，也未接入遊戲。
## 遊戲內配樂

- 首頁使用《紅燈引魂》連奏版，點「試聽首頁配樂」後播放。
- 144 BPM 的《紅綢驟雨》保留為前版草稿。現行戰鬥使用 120 BPM 分段配樂、末段急鼓及勝敗尾奏，見 [鬼新娘互動音訊](BRIDE-AUDIO.md)。
- ghost-bride-battle-loop-v01.wav 是 44.1 kHz 立體聲草稿。render_ghost_bride_battle.py 可重製戰鬥版與瀏覽器用的兩份單聲道音檔。