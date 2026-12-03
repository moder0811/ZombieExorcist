# 鬼新娘互動音訊

## 曲段與遊戲事件

- 一階與二階各 8 小節，120 BPM、4/4 拍。二階轉場先響起短音，下一個可用的小節線接入新樂段。
- 二階血量降至四分之一時，在小節線疊入急鼓。勝敗各有短尾奏。
- 語音原檔是乾聲。遊戲依台詞加入祠堂殘響、降調複聲和配樂閃避。二階複聲較重。
- 首頁試聽播放現有的 `ghost-bride-title.wav`。

## 來源與重製

- VSCO 2 Community Edition 的大提琴撥弦及揉弦 WAV 採 CC0 1.0。使用上游版本 `440300901dfe9275fd84e0b7763af1f8443ae62e`，授權全文隨樣本收錄。鼓、鈴與曲段由製作程式合成或編寫。 [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e)
- 中文女聲使用 Kokoro 82M v1.1 zh 的 `zf_001`。模型頁標示 Apache 2.0，並說明中文訓練資料由 LongMaoData 授權。遊戲發行包只包含生成 WAV。 [Kokoro 中文模型](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh)
- 執行 `python audio-source/render_adaptive_score.py` 可用 NumPy 和同目錄的取樣重製遊戲配樂。
- 語音以 Python、NumPy、Sherpa ONNX 2.0.3 及 Kokoro v1.1 zh 量化版（聲線 ID 3）執行 `python audio-source/render_bride_voice.py <model_dir>`。輸出位於 `public/audio/bride/`。 [量化模型與發音詞表](https://huggingface.co/csukuangfj/kokoro-int8-multi-lang-v1_1)
